import { useCallback, useEffect, useRef } from 'react';
import { useI18n } from '../i18n';
import { shortName } from '../world/names';
import type { LandmarkRecord } from '../world/phase0';
import { Icon } from './icons';
import type { PinnedPhoto } from './photos';
import type { Story } from './stories';

/** One story about a place, with where it comes from. */
export function StoryCard({
  story,
  landmarks,
  onClose,
  onPhoto,
}: {
  story: Story;
  landmarks: LandmarkRecord[];
  onClose: () => void;
  onPhoto: (at: { x: number; z: number }) => void;
}) {
  const { t, lang } = useI18n();
  const place = landmarks.find((lm) => lm.id === story.lm)!;
  return (
    <article className="panel card side-card" data-keep-out aria-live="polite">
      <header>
        <div>
          <h2>{story.title[lang]}</h2>
          <p className="side-place">{shortName(place, lang)}</p>
        </div>
        <button type="button" className="tool" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {story.photos?.map((p) => (
        <figure key={p.src}>
          <img src={p.src} alt={p.caption[lang]} />
          <figcaption>
            {p.caption[lang]} © {p.credit}
          </figcaption>
        </figure>
      ))}
      <p className="side-text">{story.text[lang]}</p>
      <div className="card-actions">
        <a className="link" href={story.source.url} target="_blank" rel="noreferrer">
          {t('story.source', { name: story.source.name })}
        </a>
        <button
          type="button"
          className="action quiet"
          onClick={() => onPhoto({ x: place.x + 12, z: place.z + 12 })}
        >
          <Icon name="photo" />
          {t('photo.add')}
        </button>
      </div>
    </article>
  );
}

/** Shows a stored picture in an <img>, and frees its address when the image goes. */
const usePicture = (picture: Blob) =>
  useCallback(
    (img: HTMLImageElement) => {
      const url = URL.createObjectURL(picture);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [picture],
  );

/** A photo somebody pinned here. */
export function PhotoCard({
  photo,
  onClose,
  onDelete,
}: {
  photo: PinnedPhoto;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const picture = usePicture(photo.picture);
  return (
    <article className="panel card side-card photo-card" data-keep-out>
      <figure>
        <img ref={picture} alt={photo.caption || t('photo.untitled')} />
      </figure>
      <header>
        <h2>{photo.caption || t('photo.untitled')}</h2>
        <button type="button" className="tool" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="card-actions">
        <p className="fine">{t('photo.private')}</p>
        <button type="button" className="action quiet" onClick={onDelete}>
          {t('photo.delete')}
        </button>
      </div>
    </article>
  );
}

export interface Draft {
  x: number;
  z: number;
  picture: Blob;
  thumb: string;
}

/** A picture was chosen: say what it shows, then pin it. */
export function PhotoSheet({
  draft,
  onKeep,
  onClose,
}: {
  draft: Draft;
  onKeep: (caption: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = usePicture(draft.picture);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="panel photo-sheet"
      aria-label={t('photo.add')}
      onCancel={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onKeep(String(new FormData(e.currentTarget).get('caption') ?? '').trim());
        }}
      >
        <img ref={picture} alt="" />
        <label>
          {t('photo.caption')}
          <input name="caption" type="text" maxLength={120} autoFocus autoComplete="off" />
        </label>
        <p className="fine">{t('photo.private')}</p>
        <div className="card-actions">
          <button type="submit" className="action">
            {t('photo.keep')}
          </button>
          <button type="button" className="action quiet" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
