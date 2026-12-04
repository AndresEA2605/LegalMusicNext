import { PrelaunchWorkspace } from "../../../components/prelaunch-workspace";

export default async function PrelaunchPage({ params }: { params: Promise<{ workId: string }> }) {
  const { workId } = await params;
  return <PrelaunchWorkspace workId={workId} />;
}
