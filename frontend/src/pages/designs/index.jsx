import { useOutletContext } from 'react-router-dom';
import Dashboard1 from '../Dashboard';
import Calls1 from '../Calls';
import * as Classic from './Classic';
import * as Soft from './Soft';
import * as Briefing from './Briefing';
import * as Minimal from './Minimal';
import * as Bold from './Bold';
import './designs.css';
import './agentic-erp.css';

/** Design 1 ('') is the original page; the others are whole different layouts of the same data. */
const PAGES = {
  '': { Dashboard: Dashboard1, Calls: Calls1 },
  classic: Classic,
  soft: Soft,
  topnav: Briefing,
  minimal: Minimal,
  bold: Bold,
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
