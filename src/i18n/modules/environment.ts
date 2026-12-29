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
  'env.notConnected': ['غير متصلة', 'Non connecté', 'Not connected'],
  'env.notConnectedHint': [
    'لا يوجد خادم مركزي مرتبط بهذه النسخة، لذلك لا تُعرض ولا تُسجَّل أي بيانات حقيقية.',
    "Aucun serveur central n'est relié à cette version : aucune donnée réelle n'est affichée ni enregistrée.",
    'No central server is linked to this version, so no real record is shown or stored.',
  ],
  'env.logoAlt': ['شعار أوراس نظافة', 'Logo OUReS NADHAF', 'OUReS NADHAF logo'],
});
