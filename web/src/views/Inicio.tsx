import { useEffect, useRef, useState } from 'react';
import { Users, Images, TerminalSquare, Smartphone } from 'lucide-react';
import Logo from './Logo';
import PinterestBackground from './PinterestBackground';

type Props = { onOpen: (section: 'clientes' | 'fotos' | 'codigo' | 'conexion') => void };

// The reveal plays once per session; after that the screen opens already assembled.
const PLAYED_KEY = 'dyzen:intro-played';

export default function Inicio({ onOpen }: Props) {
  const [played] = useState(() => sessionStorage.getItem(PLAYED_KEY) === '1');
  const [skipped, setSkipped] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    sessionStorage.setItem(PLAYED_KEY, '1');
    video.current?.play().catch(() => {});
  }, []);

  const still = played || skipped;

  return (
    <div className={`inicio${still ? ' is-still' : ''}`} onPointerDown={() => setSkipped(true)}>
      <PinterestBackground className="inicio-pin-video" />
      <video
        ref={video}
        className="inicio-video"
        src="/media/intro.mp4"
        poster="/media/intro-poster.jpg"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      />
      <div className="inicio-veil" aria-hidden="true" />
      <button className="inicio-conexion" onClick={(e) => { e.stopPropagation(); onOpen('conexion'); }} aria-label="Conexión con el celular">
        <Smartphone size={19} strokeWidth={1.8} />
      </button>

      <main className="inicio-stage">
        <h1 className="brand">
          <Logo className="brand-logo" title="" />
          <span className="brand-word" aria-label="Dyzen">
            {'DYZEN'.split('').map((ch, i) => (
              <span key={i} className="brand-letter" style={{ '--i': i } as React.CSSProperties} aria-hidden="true">{ch}</span>
            ))}
          </span>
        </h1>

        <nav className="inicio-actions" aria-label="Secciones">
          <button className="act act-main" onClick={() => onOpen('clientes')}>
            <Users size={20} strokeWidth={1.8} />
            Clientes
          </button>
          <div className="act-row">
            <button className="act" onClick={() => onOpen('fotos')}>
              <Images size={20} strokeWidth={1.8} />
              Fotos
            </button>
            <button className="act" onClick={() => onOpen('codigo')}>
              <TerminalSquare size={20} strokeWidth={1.8} />
              Código
            </button>
          </div>
        </nav>
      </main>
    </div>
  );
}
