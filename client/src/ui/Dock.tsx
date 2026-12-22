import { useI18n, type Key } from '../i18n';
import type { CameraMode } from '../world/World';
import { Icon, type IconName } from './icons';

export type DockChoice = CameraMode | 'tour';

const CHOICES: { id: DockChoice; icon: IconName; label: Key }[] = [
  { id: 'orbit', icon: 'fly', label: 'dock.fly' },
  { id: 'walk', icon: 'walk', label: 'dock.walk' },
  { id: 'ride', icon: 'ride', label: 'dock.ride' },
  { id: 'tour', icon: 'tour', label: 'dock.tour' },
];

/** The four ways to see the city. */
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
