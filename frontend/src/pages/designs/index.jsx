import { useOutletContext } from 'react-router-dom';
import Dashboard1 from '../Dashboard';
import Calls1 from '../Calls';
import * as Classic from './Classic';
import * as Soft from './Soft';
import * as Briefing from './Briefing';
import * as Minimal from './Minimal';
import * as Bold from './Bold';
import * as Command from './Command';
import CommandDetail from './CommandDetail';
import * as Triage from './Triage';
import * as Depth from './Depth';
import TriageDetail from './TriageDetail';
import ClassicDetail from './ClassicDetail';
import CallDetail1 from '../CallDetail';
import './designs.css';
import './agentic-erp.css';
import './command.css';

/** Design 1 ('') is the original page; the others are whole different layouts of the same data. */
const PAGES = {
  '': { Dashboard: Dashboard1, Calls: Calls1 },
  classic: Classic,
  soft: Soft,
  topnav: Briefing,
  minimal: Minimal,
  bold: Bold,
  command: Command,
  triage: Triage,
  depth: Depth,
  erp: { Dashboard: Dashboard1, Calls: Calls1 }, // Agentic-ERP: the standard pages in the ERP's own style (agentic-erp.css)
};

export function DashboardPage() {
  const { design } = useOutletContext();
  const P = (PAGES[design] || PAGES['']).Dashboard;
  return <P key={design} />;
}

export function CallsPage() {
  const { design } = useOutletContext();
  const P = (PAGES[design] || PAGES['']).Calls;
  return <P key={design} />;
}

/** The call page: designs 2, 8, 9 and 10 have their own layouts, every other design uses the standard one. */
export function CallDetailPage() {
  const { design } = useOutletContext();
  if (design === 'command') return <CommandDetail />;
  if (design === 'classic') return <ClassicDetail />;
  if (design === 'triage' || design === 'depth') return <TriageDetail />;
  return <CallDetail1 />;
}
