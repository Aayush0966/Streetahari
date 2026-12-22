/**
 * The guided tour, in the order a visitor would go round. Only landmarks whose look is
 * backed by photos (status from_photo in pipeline/overrides/landmarks.yaml).
 */
export const TOUR_STOPS = [
  'chowk',
  'central_plaza',
  'sangit_chowk',
  'city_office',
  'mechikali_pokhari',
  'radha_krishna_mandir',
  'national_galli',
  'bishal_bazaar',
] as const;
export type TourStop = (typeof TOUR_STOPS)[number];

/** Seconds spent circling each stop. */
export const TOUR_STAY = 9;

export interface TourState {
  id: TourStop;
  index: number;
  total: number;
  playing: boolean;
}
