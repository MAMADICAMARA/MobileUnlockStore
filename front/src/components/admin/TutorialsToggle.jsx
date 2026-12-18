import { CirclePlay } from 'lucide-react';
import systemService from '../../services/systemService';
import SectionToggle from './SectionToggle';

const TutorialsToggle = () => (
  <SectionToggle
    flag="tutorialsEnabled"
    save={systemService.setTutorials}
    icon={CirclePlay}
    title="Tutoriels publics"
    confirmShow="Afficher les tutoriels dans la navigation publique et les rendre accessibles à tous ?"
    confirmHide="Masquer les tutoriels de la navigation et bloquer leur accès public ? (Vous pouvez toujours les préparer ici.)"
  />
);

export default TutorialsToggle;
