import { useI18n, type Key } from '../i18n';
import type { CameraMode } from '../world/World';
import { Icon, type IconName } from './icons';

export type DockChoice = CameraMode | 'tour' | 'film' | 'years';

/** The three ways to move about yourself are always there; the rest are in the menu. */
const CHOICES: { id: DockChoice; icon: IconName; label: Key; always?: true }[] = [
  { id: 'orbit', icon: 'fly', label: 'dock.fly', always: true },
  { id: 'walk', icon: 'walk', label: 'dock.walk', always: true },
  { id: 'bike', icon: 'bike', label: 'dock.bike', always: true },
  { id: 'ride', icon: 'ride', label: 'dock.ride' },
  { id: 'tour', icon: 'tour', label: 'dock.tour' },
  { id: 'years', icon: 'years', label: 'dock.years' },
];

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
      {CHOICES.filter((c) => c.always || c.id === active).map(({ id, icon, label }) => (
        <button
          key={id}
          type="button"
          className="dock-choice"
          aria-pressed={active === id}
          title={id === 'orbit' && active === id ? t('dock.home') : undefined}
          onClick={() => onChoose(id)}
        >
          <Icon name={icon} />
          {t(label)}
        </button>
      ))}
    </nav>
  );
}
