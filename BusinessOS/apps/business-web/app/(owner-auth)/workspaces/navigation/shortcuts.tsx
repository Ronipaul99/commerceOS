import { StepLink } from "./workflows";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { destination } from "./map";
import type { PageId } from "./map";
import styles from "./shortcuts.module.css";

const tasks: [PageId, IconName, string, string][] = [
  ["products", "box", "Manage products", "Variants, SKUs and product details"],
  ["inventory", "layers", "Check inventory", "Balances, receipts and stock movements"],
  ["monitor", "chart", "Review low stock", "Reorder points and discrepancies"],
  ["imports", "upload", "Import data", "Map columns and review changes"],
  ["transfers", "truck", "Transfer stock", "Dispatch and receive between branches"],
  ["counts", "checklist", "Count stock", "Tallies, recounts and variances"],
  ["holds", "box", "Review holds", "Reserved stock and releases"],
  ["adjustments", "settings", "Review adjustments", "Corrections and quarantine"],
  ["team", "people", "Manage team", "Invitations and assignments"],
  ["branches", "building", "Manage locations", "Branches, locations and registers"],
  ["profile", "building", "Business profile", "Business details and settings"],
  ["roles", "people", "Review access", "Roles and permissions"],
];

export function Shortcuts({ allowed, draft }: { allowed: ReadonlySet<PageId>; draft: boolean }) {
  const links = tasks.filter(([id]) => allowed.has(id) && (!draft ||
    ["profile","branches","imports","team","products","roles"].includes(id))).slice(0, 6);
  return <div className={styles.launch}>
    {draft && allowed.has("onboarding") && <StepLink className={styles.setup} href="/workspaces/onboarding">
      <Icon name="checklist" /><span>Workspace setup<small>Continue onboarding</small></span>
      <Icon name="right" size={16} /></StepLink>}
    {!!links.length && <h3>{draft ? "Setup tasks" : "Quick access"}</h3>}
    {!!links.length && <div className={styles.shortcuts}>
      {links.map(([id, icon, title, description]) => <StepLink key={id} href={destination(id).href!}>
        <span className={styles.tile}><Icon name={icon} /></span>
        <span>{title}<small>{description}</small></span>
        <Icon name="right" size={16} />
      </StepLink>)}
    </div>}
    {!draft && allowed.has("onboarding") && <StepLink href="/workspaces/onboarding" className={styles.setup}>
      <Icon name="checklist" /><span>Workspace setup<small>Review setup and activation details</small></span>
      <Icon name="right" size={16} /></StepLink>}
  </div>;
}
