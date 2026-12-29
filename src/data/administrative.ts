/**
 * Administrative structure of the wilaya of Khenchela (code 40): 8 daïras, 21 communes.
 *
 * Membership of each commune follows the published district lists (Wikipedia, cross-checked against
 * OpenStreetMap for the daïra of Bouhmama). The founding text is Décret exécutif n° 91-306 of 24 August 1991,
 * which could not be read here, so `ADMIN_SOURCE_CONFIRMED` stays false until OUReS NADHAF confirms the list.
 * No boundary or coordinate is stated: boundaries are imported by a GIS administrator with their source.
 */
export interface Daira { id: string; nameAr: string; nameFr: string }
export interface Commune { id: string; dairaId: string; nameAr: string; nameFr: string }

export const ADMIN_SOURCE_CONFIRMED = false;
export const WILAYA = { id: '40', nameAr: 'خنشلة', nameFr: 'Khenchela' };

export const DAIRAS: readonly Daira[] = [
  { id: 'D-KHENCHELA', nameAr: 'خنشلة', nameFr: 'Khenchela' },
  { id: 'D-AIN-TOUILA', nameAr: 'عين الطويلة', nameFr: 'Aïn Touila' },
  { id: 'D-BABAR', nameAr: 'بابار', nameFr: 'Babar' },
  { id: 'D-BOUHMAMA', nameAr: 'بوحمامة', nameFr: 'Bouhmama' },
  { id: 'D-CHECHAR', nameAr: 'ششار', nameFr: 'Chechar' },
  { id: 'D-EL-HAMMA', nameAr: 'الحامة', nameFr: 'El Hamma' },
  { id: 'D-KAIS', nameAr: 'قايس', nameFr: 'Kaïs' },
  { id: 'D-OULED-RECHACHE', nameAr: 'أولاد رشاش', nameFr: 'Ouled Rechache' },
];

const c = (id: string, dairaId: string, nameAr: string, nameFr: string): Commune => ({ id, dairaId, nameAr, nameFr });
export const COMMUNES: readonly Commune[] = [
  c('khenchela', 'D-KHENCHELA', 'خنشلة', 'Khenchela'),
  c('ain-touila', 'D-AIN-TOUILA', 'عين الطويلة', 'Aïn Touila'),
  c('mtoussa', 'D-AIN-TOUILA', 'متوسة', "M'Toussa"),
  c('babar', 'D-BABAR', 'بابار', 'Babar'),
  c('bouhmama', 'D-BOUHMAMA', 'بوحمامة', 'Bouhmama'),
  c('chelia', 'D-BOUHMAMA', 'شلية', 'Chélia'),
  c('msara', 'D-BOUHMAMA', 'أمصارة', "M'Sara"),
  c('yabous', 'D-BOUHMAMA', 'يابوس', 'Yabous'),
  c('chechar', 'D-CHECHAR', 'ششار', 'Chechar'),
  c('djellal', 'D-CHECHAR', 'جلال', 'Djellal'),
  c('el-oueldja', 'D-CHECHAR', 'الولجة', 'El Oueldja'),
  c('khirane', 'D-CHECHAR', 'خيران', 'Khirane'),
  c('el-hamma', 'D-EL-HAMMA', 'الحامة', 'El Hamma'),
  c('baghai', 'D-EL-HAMMA', 'بغاي', 'Baghaï'),
  c('ensigha', 'D-EL-HAMMA', 'انسيغة', 'Ensigha'),
  c('tamza', 'D-EL-HAMMA', 'تامزة', 'Tamza'),
  c('kais', 'D-KAIS', 'قايس', 'Kaïs'),
  c('remila', 'D-KAIS', 'الرميلة', 'Remila'),
  c('taouzient', 'D-KAIS', 'تاوزيانت', 'Taouzianat'),
  c('ouled-rechache', 'D-OULED-RECHACHE', 'أولاد رشاش', 'Ouled Rechache'),
  c('el-mahmal', 'D-OULED-RECHACHE', 'المحمل', 'El Mahmal'),
];

export const communeById = (id: string | null | undefined): Commune | undefined => COMMUNES.find((x) => x.id === id);
export const dairaById = (id: string | null | undefined): Daira | undefined => DAIRAS.find((x) => x.id === id);
export const dairaOf = (communeId: string | null | undefined): Daira | undefined => dairaById(communeById(communeId)?.dairaId);
