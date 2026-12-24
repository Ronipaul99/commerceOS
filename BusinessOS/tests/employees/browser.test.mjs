import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { branch, client, employeesFixture, verified, withMailbox, workspace } from "./fixtures.mjs";

test("M029-06: Team, verified acceptance and scoped offboarding in Chromium", { timeout: 200_000 }, async t => {
  const fixture = employeesFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/team", flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0",
    BUSINESSOS_EMPLOYEES_FIXTURE_UI: "1" }, ...fixture.options }, async (context, open) => {
    const a = await workspace(context, fixture, "Tenant A"), user = await verified(context, "team@example.test");
    const issues = [];
    const ownerPage = await open(a.owner);
    ownerPage.on("pageerror", error => issues.push(error.message));
    const { origin } = new URL(ownerPage.url()), owner = client(context.app, a.owner, origin);
    const a1 = await branch(context, owner, a.tenant, "A1");
    await branch(context, owner, a.tenant, "A2");
    await ownerPage.reload();
    await ownerPage.getByText("No employees yet.").waitFor();
    const evidence = process.env.M0209_EVIDENCE_DIR;
    const capture = async name => {
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await ownerPage.screenshot({ path: join(evidence, name + "-" + ownerPage.viewportSize().width + ".png") });
    };
    await ownerPage.setViewportSize({ width: 1440, height: 960 });
    await ownerPage.getByRole("button", { name: "Add employee" }).press("Enter");
    await ownerPage.getByLabel("Display name").fill("Synthetic teammate");
    await capture("add-employee");
    await ownerPage.getByRole("button", { name: "Save employee" }).press("Enter");
    await ownerPage.getByRole("heading", { name: "Synthetic teammate" }).waitFor();
    await ownerPage.waitForFunction(() => globalThis.document.activeElement.id === "employee-name");
    await ownerPage.getByLabel("Verified email address").fill("team@example.test");
    await ownerPage.getByLabel("Branch", { exact: true }).selectOption(a1);
    await ownerPage.getByLabel("Branch role").selectOption("CASHIER_SALES");
    const localDate = await ownerPage.evaluate(() => {
      const date = new Date(Date.now() + 2 * 86400000);
      return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
    await ownerPage.getByLabel("Access expires").fill(localDate);
    const submit = ownerPage.getByRole("button", { name: "Send invitation" });
    assert.equal(await submit.isEnabled(), false);
    await ownerPage.getByRole("checkbox", { name: "Confirm the branch, role and access expiry." }).press("Space");
    assert.equal(await submit.isEnabled(), true);
    await ownerPage.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [320, 390, 430, 768, 1280, 1440, 1920]) {
      await ownerPage.setViewportSize({ width, height: 960 });
      assert.ok(await ownerPage.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "overflow at " + width);
      if (evidence && [390, 768, 1440].includes(width)) {
        await mkdir(evidence, { recursive: true });
        await ownerPage.evaluate(() => globalThis.scrollTo({ top: 0, behavior: "instant" }));
        await ownerPage.screenshot({ path: join(evidence, "team-" + width + ".png") });
      }
    }
    await withMailbox(context.identity, async mailbox => {
      const stop = await mailbox.start();
      try {
        await submit.press("Enter");
        await ownerPage.getByText("Delivered to test mailbox", { exact: true }).waitFor();
        const list = (await owner.send("get", "employees").expect(200)).body.items;
        const record = list.find(row => row.displayName === "Synthetic teammate");
        const message = await mailbox.message(a.tenant, record.invitation.id);
        const staffPage = await open(user);
        staffPage.on("pageerror", error => issues.push(error.message));
        await staffPage.getByRole("alert").waitFor();
        await staffPage.goto(message.url);
        await staffPage.getByRole("button", { name: "Accept invitation" }).waitFor();
        assert.equal(new URL(staffPage.url()).hash, "");
        if (evidence) await staffPage.screenshot({ path: join(evidence, "invitation-390.png"), fullPage: true });
        await staffPage.getByRole("button", { name: "Accept invitation" }).press("Enter");
        await staffPage.getByRole("heading", { name: "Invitation accepted" }).waitFor();
        await staffPage.waitForFunction(() => globalThis.document.activeElement.id === "invite-heading");
        if (evidence) await staffPage.screenshot({ path: join(evidence, "invitation-accepted-390.png"), fullPage: true });

        const employee = (await owner.send("get", "employees/" + record.id).expect(200)).body;
        const member = client(context.app, user, origin, 1);
        await member.select(employee.memberId);
        const accessible = (await member.send("get", "settings/branches").expect(200)).body.items;
        assert.deepEqual(accessible.map(row => row.id), [a1]);

        await ownerPage.reload();
        const manage = ownerPage.getByRole("button", { name: "Manage Synthetic teammate" });
        await manage.waitFor();
        await capture("employee-directory");
        await manage.press("Enter");
        await ownerPage.getByRole("button", { name: "Offboard employee" }).press("Enter");
        const remove = ownerPage.getByRole("button", { name: "Confirm offboarding" });
        await remove.waitFor();
        assert.equal(await remove.isEnabled(), false);
        await capture("offboard");
        await ownerPage.getByRole("checkbox", { name: "Confirm removal of workspace access." }).press("Space");
        await remove.press("Enter");
        await ownerPage.getByText("Employee offboarded.", { exact: true }).waitFor();
        await member.send("get", "settings/branches").expect(403);
        await staffPage.goto(message.url);
        await staffPage.getByRole("button", { name: "Accept invitation" }).press("Enter");
        await staffPage.getByRole("heading", { name: "Invitation unavailable" }).waitFor();
      } finally { await stop(); }
    });
    assert.deepEqual(issues, []);
  });
});
