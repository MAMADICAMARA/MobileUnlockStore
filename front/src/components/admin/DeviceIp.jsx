import { Bot, HelpCircle, Monitor, Server, Smartphone, Tablet } from 'lucide-react';
import { describeDevice } from '../../utils/device';

const ICONS = { phone: Smartphone, tablet: Tablet, computer: Monitor, robot: Bot, server: Server, unknown: HelpCircle };

/** Adresse IP d'une ligne du journal, et l'appareil en dessous. Un clic sélectionne l'adresse entière. */
const DeviceIp = ({ log, className = '' }) => {
  const { ip, name, kind } = describeDevice(log);
  const Icon = ICONS[kind];
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <Icon className="h-5 w-5 shrink-0 text-cyan-400" aria-hidden="true" />
      <div className="min-w-0">
        <p className={`select-all font-mono text-sm font-semibold text-white ${ip.includes(':') ? 'min-w-[9rem] max-w-[11rem] break-all' : 'whitespace-nowrap'}`}>{ip}</p>
        <p className="text-xs text-slate-400" title={log.userAgent || undefined}>{name}</p>
      </div>
    </div>
  );
};

export default DeviceIp;
