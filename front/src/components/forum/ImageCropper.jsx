// Recadrage d'une image : on la déplace et on la zoome sous un cadre carré fixe.
// Souris (glisser, molette), doigts (glisser, pincer) et clavier (flèches, + et −).
import { useState, useEffect, useRef } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import Dialog from '../ui/Dialog';
import { cropImage, maxZoom, moveView, visibleSide } from '../../utils/cropImage';

const MARGIN = 20;     // bord de l'image laissé visible autour du cadre (px)
const KEY_STEP = 24;   // déplacement par appui sur une flèche (px)
const ZOOM_STEP = 1.25;

// Un ou deux doigts : leur centre et leur écartement.
const gesture = ([a, b = a]) => ({
  center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
  spread: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
});

const ImageCropper = ({ image, initialView, onCancel, onDone }) => {
  const stageRef = useRef(null);
  const imgRef   = useRef(null);
  const pointers = useRef(new Map());
  const [url, setUrl]     = useState(null);
  const [frame, setFrame] = useState(0); // côté du cadre à l'écran (px)
  const [view, setView]   = useState(initialView || { x: image.width / 2, y: image.height / 2, zoom: 1 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.file]);

  useEffect(() => {
    const stage = stageRef.current;
    stage.focus({ preventScroll: true }); // sinon le focus est sur la croix : Entrée annulerait le recadrage
    const observer = new ResizeObserver(() => setFrame(Math.min(stage.clientWidth, stage.clientHeight) - 2 * MARGIN));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Position du pointeur, depuis le centre du cadre.
  const pointOf = (e) => {
    const box = stageRef.current.getBoundingClientRect();
    return [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
  };

  // Écouteur natif : React ne permet pas d'empêcher le défilement de la page depuis onWheel.
  useEffect(() => {
    const stage = stageRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const from = pointOf(e);
      const factor = Math.exp(-e.deltaY / (e.ctrlKey ? 100 : 400)); // ctrlKey : pincement sur un pavé tactile
      setView(v => moveView(image, v, frame, { from, zoom: v.zoom * factor }));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [image, frame]);

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, pointOf(e));
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    const before = gesture([...pointers.current.values()]);
    pointers.current.set(e.pointerId, pointOf(e));
    const after = gesture([...pointers.current.values()]);
    setView(v => moveView(image, v, frame, {
      from: before.center,
      to: after.center,
      zoom: v.zoom * (after.spread / before.spread),
    }));
  };
  const onPointerEnd = (e) => pointers.current.delete(e.pointerId);

  const zoomBy = (factor) => setView(v => moveView(image, v, frame, { zoom: v.zoom * factor }));

  const onKeyDown = (e) => {
    const move = {
      ArrowLeft:  [KEY_STEP, 0],
      ArrowRight: [-KEY_STEP, 0],
      ArrowUp:    [0, KEY_STEP],
      ArrowDown:  [0, -KEY_STEP],
    }[e.key];
    if (move) setView(v => moveView(image, v, frame, { to: move }));
    else if (e.key === '+') zoomBy(ZOOM_STEP);
    else if (e.key === '-') zoomBy(1 / ZOOM_STEP);
    else return;
    e.preventDefault();
  };

  const finish = async () => {
    setReady(false);
    try {
      onDone(await cropImage(imgRef.current, image, view), view);
    } catch (err) {
      setError(err.message);
      setReady(true);
    }
  };

  const scale = frame / visibleSide(image, view.zoom);
  const limit = maxZoom(image);
  const zoomButton = 'w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40 disabled:pointer-events-none';

  return (
    // « dark » : le forum est toujours sombre, même si le site est en thème clair.
    <div className="dark">
      <Dialog title="Recadrer l'image" onClose={onCancel} closeOnBackdrop={false} className="w-[min(32rem,94vw)]">
        <p className="px-5 py-3 text-sm text-slate-300">
          Glissez l'image pour placer le problème dans le cadre, puis zoomez.
        </p>

        <div
          ref={stageRef}
          tabIndex={0}
          role="application"
          aria-label="Zone de recadrage. Flèches pour déplacer l'image, plus et moins pour zoomer."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
          className="group relative w-full aspect-square max-h-[calc(100dvh-18rem)] min-h-[220px] overflow-hidden bg-black touch-none select-none cursor-grab active:cursor-grabbing focus:outline-none"
        >
          {url && (
            <img
              ref={imgRef}
              src={url}
              alt=""
              draggable={false}
              onLoad={() => setReady(true)}
              className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
              style={{
                width: image.width * scale,
                height: image.height * scale,
                transform: `translate(${-view.x * scale}px, ${-view.y * scale}px)`,
              }}
            />
          )}
          {/* Le cadre ; son ombre assombrit tout ce qui sera coupé. */}
          <div
            className="absolute inset-0 m-auto pointer-events-none outline outline-2 outline-white group-focus-visible:outline-4 group-focus-visible:outline-blue-400"
            style={{ width: frame, height: frame, boxShadow: '0 0 0 9999px rgba(0,0,0,0.6)' }}
          />
        </div>

        <div className="px-5 pt-2 pb-5 space-y-3">
          {limit > 1 && (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={view.zoom <= 1} aria-label="Dézoomer" className={zoomButton}>
                <ZoomOut className="w-5 h-5" />
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={Math.log(view.zoom) / Math.log(limit)}
                onChange={e => setView(v => moveView(image, v, frame, { zoom: limit ** Number(e.target.value) }))}
                aria-label="Zoom"
                aria-valuetext={`${Math.round(view.zoom * 100)} %`}
                className="flex-1 min-w-0 h-11 accent-blue-500 [color-scheme:dark] cursor-pointer"
              />
              <button type="button" onClick={() => zoomBy(ZOOM_STEP)} disabled={view.zoom >= limit} aria-label="Zoomer" className={zoomButton}>
                <ZoomIn className="w-5 h-5" />
              </button>
            </div>
          )}

          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

          <div className="flex gap-3">
            <button type="button" onClick={onCancel} className="flex-1 min-h-[44px] rounded-lg border border-white/15 bg-white/[0.03] hover:bg-white/10 text-sm font-semibold text-slate-200 transition-colors">
              Annuler
            </button>
            <button
              type="button"
              onClick={finish}
              disabled={!ready || !frame}
              className="flex-1 min-h-[44px] rounded-lg text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
              style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
            >
              Valider
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};

export default ImageCropper;
