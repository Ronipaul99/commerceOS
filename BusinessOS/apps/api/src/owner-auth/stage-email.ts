import { Queue, Worker } from "bullmq";
import { InstancePrincipalsAuthenticationDetailsProviderBuilder, NoRetryConfigurationDetails, Region } from "oci-common";
import { EmailDPClient } from "oci-emaildataplane";
import { deliverOwnerEmail, scheduleOwnerEmail } from "./delivery.js";
import { emailAddress, type OwnerIdentity } from "./service.js";
import { stagingVerificationEmail } from "./verification-email.js";

export async function runPasswordEmailWorker(identity: OwnerIdentity, compartmentId: string) {
  const purposes = ["PASSWORD_REGISTER", "PASSWORD_RESET",
    ...(identity.stagePasswordLinkEnabled ? ["PASSWORD_LINK" as const] : []),
    ...(identity.stageRolePilot ? ["VERIFY_ENROLLMENT_CONTACT" as const] : []),
  ] as const;
  if (!/^ocid1\.(?:tenancy|compartment)\.oc1\.\.[a-z0-9]+$/.test(compartmentId)) throw new Error("Invalid OCI sender compartment");
  const authenticationDetailsProvider = await new InstancePrincipalsAuthenticationDetailsProviderBuilder().build();
  const email = new EmailDPClient({ authenticationDetailsProvider });
  email.region = Region.US_PHOENIX_1;
  const connection = { host: "auth-redis", port: 6379, connectTimeout: 1800, maxRetriesPerRequest: null };
  const name = "owner-stage-email";
  const queue = new Queue(name, { connection: { ...connection, maxRetriesPerRequest: 0, enableOfflineQueue: false } });
  queue.on("error", () => {});
  const worker = new Worker<{ deliveryId: string }>(name, job => deliverOwnerEmail(identity, job.data.deliveryId, async message => {
    await email.submitEmail({
      retryConfiguration: NoRetryConfigurationDetails,
      opcRequestId: message.deliveryId,
      submitEmailDetails: {
        sender: { compartmentId, senderAddress: { email: "no-reply@amibey.com", name: "BusinessOS staging" } },
        recipients: { to: [{ email: emailAddress(message.address) }] },
        subject: "Your BusinessOS staging verification code",
        ...stagingVerificationEmail(message.code),
      },
    });
  }, purposes), { connection, concurrency: 1 });
  worker.on("error", () => {});
  let scheduling: Promise<void> | undefined;
  const timer = setInterval(() => {
    scheduling ??= scheduleOwnerEmail(identity, deliveryId => queue.add("deliver", { deliveryId },
      { jobId: "email-" + deliveryId, removeOnComplete: true, removeOnFail: true }), purposes)
      .catch(() => {}).finally(() => { scheduling = undefined; });
  }, 1500);
  return async () => {
    clearInterval(timer);
    await scheduling;
    await worker.close();
    await queue.close();
  };
}
