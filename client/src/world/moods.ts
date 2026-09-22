/** Names of the weathers and festivals, apart from the 3D code so the page can load first. */
export const WEATHER_NAMES = ['clear', 'rain', 'fog'] as const;
export type WeatherName = (typeof WEATHER_NAMES)[number];
export const FESTIVAL_NAMES = ['tihar', 'holi', 'chhath'] as const;
export type FestivalName = (typeof FESTIVAL_NAMES)[number];
