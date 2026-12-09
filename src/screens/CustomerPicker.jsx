import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { call } from "../lib/api";
import { useDebounced } from "../lib/useDebounced";
import { customerLabel } from "../lib/format";

/** Search box that lists saved customers; choosing one calls onPick(customer). */
export default function CustomerPicker({ onPick }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [hl, setHl] = useState(0);
  const box = useRef(null);
  const q = useDebounced(text, 150);

  useEffect(() => {
    if (!open) return;
    let live = true;
    call("customers:list", q).then((l) => {
      if (live) {
        setList(l.slice(0, 30));
        setHl(0);
      }
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [q, open]);

  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (c) => {
    onPick(c);
    setText("");
    setOpen(false);
  };

  function onKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setHl((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter" && open && list[hl]) { e.preventDefault(); pick(list[hl]); }
    else if (e.key === "Escape") setOpen(false);
  }

  return (
    <div className="picker" ref={box}>
      <div className="search search-wide">
        <Search size={20} />
        <input
          placeholder="Find a saved customer (type a name, company or phone)"
          value={text}
          onChange={(e) => { setText(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          aria-label="Find a saved customer"
        />
      </div>
      {open && (
        <ul className="picker-list" role="listbox">
          {list.length === 0 ? (
            <li className="muted picker-empty">No saved customer found. Type the details below; they are saved with the invoice.</li>
          ) : (
            list.map((c, i) => (
              <li
                key={c.id}
                role="option"
                aria-selected={i === hl}
                className={i === hl ? "hl" : ""}
                onMouseEnter={() => setHl(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(c); }}
              >
                <strong>{customerLabel(c)}</strong>
                <span className="muted">{[c.phone, c.email].filter(Boolean).join("  ·  ")}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
