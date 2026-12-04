// Is a profile an Argentine business? Dyzen only keeps those.
// A clear Argentine sign wins ("perfumes Perú en Buenos Aires" is in Argentina).
// Without one, a sign of another country drops it, and so does having no sign at
// all: searches always include an Argentine place, so a real local business
// (the place searched is not evidence: it is stored on every result)
// almost always says where it is, writes in voseo, or has a +54 number.
import { PROVINCIAS, CIUDADES } from './rubros.js';

const strip = (s) => String(s || '').normalize('NFKC').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const AR_PLACES = [...new Set([...PROVINCIAS, ...CIUDADES, 'CABA', 'Capital Federal', 'AMBA', 'GBA', 'Conurbano',
  'Zona Norte', 'Zona Sur', 'Zona Oeste', 'Palermo', 'Belgrano', 'Caballito', 'Flores', 'Once', 'Recoleta', 'Almagro',
  'Villa Crespo', 'San Telmo', 'Avellaneda', 'Banfield', 'Adrogue', 'Temperley', 'Berazategui', 'Florencio Varela',
  'Moreno', 'Merlo', 'Ituzaingo', 'Castelar', 'Haedo', 'Ramos Mejia', 'San Justo', 'Gonzalez Catan', 'Villa Luzuriaga',
  'Isidro Casanova', 'Laferrere', 'Caseros', 'San Martin', 'Vicente Lopez', 'Olivos', 'Martinez', 'San Fernando',
  'Escobar', 'Jose C. Paz', 'San Miguel', 'Malvinas Argentinas', 'Ezeiza', 'Esteban Echeverria', 'Canuelas',
  'Lujan', 'Zarate', 'Campana', 'Junin', 'Pergamino', 'Olavarria', 'Necochea', 'Villa Carlos Paz', 'San Nicolas'])].map(strip);

const AR_WORDS = /\bargentin|🇦🇷|\bmercado ?pago\b|\bcuotas sin interes\b|\bpor mayor y menor\b|\bcorreo argentino\b|\bandreani\b|\boca\b|\bvia cargo\b/;
// Voseo verbs that business bios use ("consultá", "pedí", "escribinos", "tenés").
const VOSEO = /(?<!\p{L})(consultá|pedí|escribí|escribinos|seguinos|hacé|mirá|reservá|comprá|agendá|visitá|vení|contactanos|tenés|querés|podés|descubrí|encontrá|conocé|aprovechá|elegí|sumate|llevá|probá|animate|acercate|pasá|dale|che)(?!\p{L})/iu;

const FOREIGN = /\b(peru|lima|uruguay|montevideo|chile|santiago de chile|mexico|cdmx|guadalajara|monterrey|espana|madrid|barcelona|colombia|bogota|medellin|venezuela|caracas|paraguay|asuncion|bolivia|la paz|santa cruz de la sierra|ecuador|quito|guayaquil|miami|usa|estados unidos|brasil|sao paulo|rio de janeiro|costa rica|panama|guatemala|honduras|el salvador|nicaragua|republica dominicana|puerto rico|cuba)\b|🇵🇪|🇺🇾|🇨🇱|🇲🇽|🇪🇸|🇨🇴|🇻🇪|🇵🇾|🇧🇴|🇪🇨|🇺🇸|🇧🇷/;
const FOREIGN_DOMAIN = /\.(pe|uy|cl|mx|es|co|ve|py|bo|ec|br)(\/|\s|$)/;
const FOREIGN_PHONE = /\+\s?(51|598|56|52|34|57|58|595|591|593|1|55)[\s\d-]{6,}/;

/** 'ar' | 'otro' | 'sin-datos' */
export function countryOf(lead) {
  const raw = [lead.name, lead.snippet, lead.address, lead.website].filter(Boolean).join(' \n ');
  const text = strip(raw);
  const phone = String(lead.whatsapp || '');
  if (phone.startsWith('54')) return 'ar';
  if (/\+\s?54[\s\d-]{8,}/.test(raw) || /\.ar(\/|\s|$)/.test(text)) return 'ar';
  if (AR_WORDS.test(text) || AR_WORDS.test(raw)) return 'ar';
  if (AR_PLACES.some((p) => p.length > 3 && new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text))) return 'ar';
  if (FOREIGN.test(text) || FOREIGN.test(raw) || FOREIGN_DOMAIN.test(text) || FOREIGN_PHONE.test(raw)) return 'otro';
  if (VOSEO.test(raw)) return 'ar';
  return 'sin-datos';
}

export const isArgentine = (lead) => countryOf(lead) === 'ar';
