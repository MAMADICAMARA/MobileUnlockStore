import { MessagesSquare } from 'lucide-react';
import systemService from '../../services/systemService';
import SectionToggle from './SectionToggle';

const ForumToggle = () => (
  <SectionToggle
    flag="forumEnabled"
    save={systemService.setForum}
    icon={MessagesSquare}
    title="Forum public"
    confirmShow="Afficher le forum dans la navigation publique et le rendre accessible à tous ?"
    confirmHide="Masquer le forum de la navigation et bloquer son accès public ? (La modération reste disponible.)"
  />
);

export default ForumToggle;
