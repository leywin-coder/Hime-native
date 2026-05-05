import ExplorerPanel from "./ExplorerPanel";
import SearchPanel from "./SearchPanel";
import ProblemsPanel from "./ProblemsPanel";
import GitPanel from "./GitPanel";
import TasksPanel from "./TasksPanel";
import DebugPanel from "./DebugPanel";

function SidebarPanels({ activePanel, explorer, search, problems, git, tasks, debug }) {
  if (activePanel === 'search') return <SearchPanel {...search} />;
  if (activePanel === 'problems') return <ProblemsPanel {...problems} />;
  if (activePanel === 'source') return <GitPanel {...git} />;
  if (activePanel === 'tasks') return <TasksPanel {...tasks} />;
  if (activePanel === 'debug') return <DebugPanel {...debug} />;
  return <ExplorerPanel {...explorer} />;
}

export default SidebarPanels;
