import { useI18n, type Key } from '../i18n';
import type { CameraMode } from '../world/World';
import { Icon, type IconName } from './icons';

export type DockChoice = CameraMode | 'tour' | 'film' | 'years';

const CHOICES: { id: DockChoice; icon: IconName; label: Key }[] = [
  { id: 'orbit', icon: 'fly', label: 'dock.fly' },
  { id: 'walk', icon: 'walk', label: 'dock.walk' },
  { id: 'bike', icon: 'bike', label: 'dock.bike' },
  { id: 'ride', icon: 'ride', label: 'dock.ride' },
  { id: 'tour', icon: 'tour', label: 'dock.tour' },
  { id: 'film', icon: 'film', label: 'dock.film' },
  { id: 'years', icon: 'years', label: 'dock.years' },
];

/** The ways to see the city: four to move about yourself, three to be shown. */
export function Dock({
  active,
  onChoose,
}: {
  active: DockChoice;
  onChoose: (c: DockChoice) => void;
}) {
  const { t } = useI18n();
  return (
    <nav className="dock" aria-label={t('dock.label')}>
      {CHOICES.map(({ id, icon, label }) => (
        <button
          key={id}
          type="button"
          className="dock-choice"
          data-choice={id}
          aria-pressed={active === id}
          onClick={() => onChoose(id)}
        >
          <Icon name={icon} />
          {t(label)}
        </button>
      ))}
    </nav>
  );
}
