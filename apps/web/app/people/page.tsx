import { PeopleWorkflow } from "../../components/people-workflow";
import { CollaboratorStudioPanel } from "../../components/collaborator-studio-panel";

export default function PeoplePage() {
  return (
    <>
      <PeopleWorkflow />
      <div className="content people-collaborator-wrap">
        <CollaboratorStudioPanel />
      </div>
    </>
  );
}
