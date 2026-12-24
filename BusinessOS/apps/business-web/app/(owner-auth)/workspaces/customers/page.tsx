import { notFound } from "next/navigation";
import { Directory } from "./directory";

export default function CustomersPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
    || process.env.BUSINESSOS_CUSTOMERS_FIXTURE_UI !== "1") notFound();
  return <Directory enquiries={process.env.BUSINESSOS_ENQUIRIES_FIXTURE_UI==="1"}/>;
}
