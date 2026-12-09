import { useEffect, useRef, useState } from "react";
import { Eraser, Check } from "lucide-react";
import { Modal } from "./ui.jsx";

const INK = "#0b1b4d";

/** Cuts away the empty space around the drawing and returns a PNG data URL (transparent background). */
function trimmedPng(canvas) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return "";
  const pad = 6;
  const w = Math.min(width, maxX - minX + 1 + pad * 2);
  const h = Math.min(height, maxY - minY + 1 + pad * 2);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d").drawImage(canvas, Math.max(0, minX - pad), Math.max(0, minY - pad), w, h, 0, 0, w, h);
  return out.toDataURL("image/png");
}

/** Pop-up where you sign with the mouse, a pen or a finger. onSave gets the picture. */
export default function SignaturePad({ title, onSave, onClose }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(c.clientWidth * dpr);
    c.height = Math.round(c.clientHeight * dpr);
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
  }, []);

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  function down(e) {
    e.preventDefault();
    try {
      canvasRef.current.setPointerCapture(e.pointerId); // keep drawing even if the pointer leaves the box
    } catch {
      /* some pens/touch screens refuse capture; drawing still works */
    }
    drawing.current = true;
    const ctx = canvasRef.current.getContext("2d");
    const [x, y] = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.01, y + 0.01); // a single tap still leaves a dot
    ctx.stroke();
    setHasInk(true);
  }

  function move(e) {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext("2d");
    const [x, y] = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  const up = () => (drawing.current = false);

  function clear() {
    const c = canvasRef.current;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setHasInk(false);
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={clear}><Eraser size={20} /> Clear</button>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!hasInk} onClick={() => onSave(trimmedPng(canvasRef.current))}>
            <Check size={20} /> Use this signature
          </button>
        </>
      }
    >
      <p className="muted">Sign inside the box with the mouse, a pen or your finger.</p>
      <div className="pad-wrap">
        <canvas
          ref={canvasRef}
          className="pad"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="Signature drawing area"
        />
        <div className="pad-line" />
      </div>
    </Modal>
  );
}
