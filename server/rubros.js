// Trades Dyzen searches for. `q` is the search term used on social networks and
// Google Maps; `osm` are OpenStreetMap tag filters (Overpass syntax).
export const RUBROS = [
  { id: 'tapiceria', label: 'Tapicería y sillones', q: 'tapicería', osm: ['[craft=upholsterer]', '[shop=furniture][name~"tapic|sill",i]'] },
  { id: 'muebles', label: 'Muebles', q: 'fábrica de muebles', osm: ['[shop=furniture]', '[craft=cabinet_maker]'] },
  { id: 'carpinteria', label: 'Carpintería', q: 'carpintería', osm: ['[craft=carpenter]'] },
  { id: 'herreria', label: 'Herrería', q: 'herrería', osm: ['[craft=metal_construction]', '[craft=blacksmith]'] },
  { id: 'colchones', label: 'Colchonería', q: 'colchonería', osm: ['[shop=bed]'] },
  { id: 'cortinas', label: 'Cortinas y deco', q: 'cortinas a medida', osm: ['[shop=curtain]', '[shop=interior_decoration]'] },
  { id: 'peluqueria', label: 'Peluquería y barbería', q: 'peluquería', osm: ['[shop=hairdresser]'] },
  { id: 'estetica', label: 'Estética y uñas', q: 'estética', osm: ['[shop=beauty]'] },
  { id: 'panaderia', label: 'Panadería y pastelería', q: 'pastelería', osm: ['[shop=bakery]', '[shop=pastry]'] },
  { id: 'gastronomia', label: 'Comida y viandas', q: 'viandas', osm: ['[amenity=fast_food]', '[shop=deli]'] },
  { id: 'ropa', label: 'Ropa e indumentaria', q: 'indumentaria', osm: ['[shop=clothes]'] },
  { id: 'mecanico', label: 'Taller mecánico', q: 'taller mecánico', osm: ['[shop=car_repair]'] },
  { id: 'electricista', label: 'Electricista', q: 'electricista', osm: ['[craft=electrician]'] },
  { id: 'plomero', label: 'Plomería y gas', q: 'plomero gasista', osm: ['[craft=plumber]'] },
  { id: 'construccion', label: 'Construcción y reformas', q: 'reformas construcción', osm: ['[craft=builder]', '[office=construction_company]'] },
  { id: 'odontologia', label: 'Odontología', q: 'odontóloga', osm: ['[amenity=dentist]', '[healthcare=dentist]'] },
  { id: 'psicologia', label: 'Psicología', q: 'psicóloga', osm: ['[healthcare=psychotherapist]'] },
  { id: 'abogacia', label: 'Abogacía', q: 'abogado', osm: ['[office=lawyer]'] },
  { id: 'contaduria', label: 'Contaduría', q: 'contador', osm: ['[office=accountant]'] },
  { id: 'veterinaria', label: 'Veterinaria', q: 'veterinaria', osm: ['[amenity=veterinary]'] },
  { id: 'gimnasio', label: 'Gimnasio y entrenamiento', q: 'gimnasio', osm: ['[leisure=fitness_centre]'] },
  { id: 'fotografia', label: 'Fotografía', q: 'fotógrafo', osm: ['[craft=photographer]', '[shop=photo]'] },
];

export const PROVINCIAS = [
  'Buenos Aires', 'Ciudad Autónoma de Buenos Aires', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba',
  'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones',
  'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán',
];

export const CIUDADES = [
  'Rosario', 'Córdoba', 'Mendoza', 'La Plata', 'Mar del Plata', 'San Miguel de Tucumán', 'Salta',
  'Santa Fe', 'Corrientes', 'Bahía Blanca', 'Resistencia', 'Posadas', 'Paraná', 'Neuquén',
  'San Juan', 'Santiago del Estero', 'San Salvador de Jujuy', 'Río Cuarto', 'Comodoro Rivadavia',
  'San Luis', 'Tandil', 'Villa María', 'San Rafael', 'Bariloche', 'Rafaela', 'Concordia',
  'Quilmes', 'Lanús', 'Lomas de Zamora', 'Morón', 'San Isidro', 'Tigre', 'Pilar', 'La Matanza',
];

export function rubroById(id) {
  return RUBROS.find((r) => r.id === id) || null;
}
