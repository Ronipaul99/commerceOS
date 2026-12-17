# Connected screen design

The [screen inventory](SCREEN_PLAN.md) defines the jobs. This pass designs the signed-in screens from the job backward. Routes are durable entry points. Layouts can change. Each action still belongs to the domain that authorizes it. No new commands, role policy, stock rules, data storage or customer-facing promises.

## Composition before wiring

| User story | Default surface | Focus and supporting views | Source and handoff |
|---|---|---|---|
| Start the day | Working business, setup status and assigned tasks first. Workspace administration is secondary. | Review stock exceptions for a permitted location, then open the source. Separate setup from active operations. | Workspace summary, authorized monitor observations and onboarding. No aggregate extrapolation from a partial page. |
| Establish a business | Guided setup with progress and return path | Edit identity in Business profile. Configure locations in Branches. Bring data into Import Center. | Preserve onboarding revision, verification and activation. Editing an active record never reopens activation. |
| Configure operating locations | Directory and selected location side by side | Registers stay inside the selected branch. Link to people and effective permissions. | Branch reads and current grants. Revalidate IDs after switching. |
| Import safely | Upload, map, preview, correct and then review | Review import and receipt are contextual drill-downs. | Carry the authoritative job or receipt reference, then inspect products or balances. |
| Prepare a product | Searchable product list with focused editor | Categories define the schema. Keep variants, media and pricing attached to the selected product. Show stock links only for saved active SKUs. | Carry a variant ID and workspace revision only. Stock resolves location, unit and available quantity on its own API before posting. |
| Receive or issue | Balance list, movement evidence and selected stock action | Show live on-hand, commitments and available stock with the receipt form. | Balance version, branch, SKU and authorization are checked again on submission. No automatic posting. |
| Protect stock | Holds, counts, adjustments and transfers as tasks around balances | Keep reference links, custody, discrepancies, approvals and retry in their owning workbench. | Hold sources, count IDs and transfer references remain scoped. No automatic approval. |
| Respond to stock exceptions | Prioritize low stock and drift for the selected location | Jump to location-specific reorder points from a balance, then inspect results from the workspace. | Revalidate workspace revision, branch and location. Show a failure when the location is no longer authorized. |
| Delegate | Team directory, pending invitations and branch roles | Open access review next to assignments. | Current permissions and step-up are checked by existing services. |
| Review sensitive changes | Profile, history and data requests | Inspect audit evidence, then review authorized exports. | Preserve masking, time limits, export workflow and owner-only actions. |

Within a work area the primary heading, task-specific actions and contextual navigation replace disconnected screen exits. On small displays the same paths wrap and cards retain their labels. Keep navigation guards on draft-sensitive tasks. Design-only flows stay in the separate screen library. Change live capabilities only through their original implementation and review gates.
