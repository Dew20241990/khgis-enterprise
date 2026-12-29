import { defineTriples } from '../define';

export const environmentModule = defineTriples({
  'env.demo': ['بيانات تجريبية', 'Données de démonstration', 'Demo data'],
  'env.demoTitle': ['بيانات تجريبية وليست بيانات المؤسسة', 'Données de démonstration, pas celles de l’établissement', 'Demo data, not institutional records'],
  'env.demoBody': [
    'كل الحاويات والمركبات والمواقع والأشخاص والأرقام في هذه الشاشة مُختلقة للعرض. التعديلات لا تُحفظ.',
    "Les conteneurs, véhicules, positions, personnes et chiffres de cet écran sont inventés pour la démonstration. Les modifications ne sont pas conservées.",
    'The containers, vehicles, locations, people and figures on this screen are invented for demonstration. Changes are not kept.',
  ],
  'env.institutional': ['بيانات المؤسسة', 'Données institutionnelles', 'Institutional data'],
  'env.openHint': [
    'افتح بيانات المؤسسة المحفوظة في الخادم المركزي. لا تختلط أبدا ببيانات العرض.',
    'Ouvrir les données du serveur central, jamais mêlées à la démonstration.',
    'Open the records of the central server. They are never mixed with demo data.',
  ],
  'env.logoAlt': ['شعار أوراس نظافة', 'Logo OUReS NADHAF', 'OUReS NADHAF logo'],
});
