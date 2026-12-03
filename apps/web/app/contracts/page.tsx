import { ContractDocumentsPanel } from "../../components/contract-documents-panel";
import { ContractsWorkflow } from "../../components/contracts-workflow";

export default function ContractsPage() {
  return <div className="content module-content"><ContractsWorkflow /><ContractDocumentsPanel /></div>;
}
