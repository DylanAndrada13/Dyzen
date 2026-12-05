export type Route = 'inicio' | 'clientes' | 'buscar' | 'prospectos' | 'mensajes' | 'fotos' | 'codigo' | 'conexion';

export const ROUTE_LABEL: Record<Route, string> = {
  inicio: 'Panel',
  clientes: 'Clientes',
  buscar: 'Buscar clientes',
  prospectos: 'Prospectos',
  mensajes: 'Mensajes',
  fotos: 'Fotos',
  codigo: 'Código',
  conexion: 'Conexión',
};
