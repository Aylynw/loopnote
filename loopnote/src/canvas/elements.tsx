import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Handle, NodeResizeControl, NodeResizer, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import type { ShapeKind } from "../boards";

/**
 * Board-only elements (FigJam's sections, text and shapes). Unlike cards they have no library
 * item: their content is saved in the board file.
 */
export const COLORS = ["gray", "yellow", "orange", "red", "pink", "violet", "blue", "teal", "green"] as const;
export type Color = (typeof COLORS)[number];

export type ElementData = { text?: string; color?: Color; shape?: ShapeKind; size?: number; autoEdit?: boolean };
export type FrameNodeType = Node<ElementData, "frame">;
export type TextNodeType = Node<ElementData, "text">;
export type ShapeNodeType = Node<ElementData, "shape">;

export const TEXT_SIZES = [
  { size: 14, label: "S" },
  { size: 20, label: "M" },
  { size: 32, label: "L" },
  { size: 56, label: "XL" },
] as const;

/** The canvas passes this down so element edits are saved and undoable like any other change. */
export const ElementActions = createContext<(id: string, patch: Partial<ElementData>) => void>(() => {});

const SIDES = [
  ["top", Position.Top],
  ["right", Position.Right],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
] as const;

/** Text that turns into an editor on double-click (or right away for a new element). */
function EditableText({
  id,
  text,
  autoEdit,
  placeholder,
  multiline = true,
  className,
}: {
  id: string;
  text: string;
  autoEdit?: boolean;
  placeholder: string;
  multiline?: boolean;
  className: string;
}) {
  const update = useContext(ElementActions);
  const [editing, setEditing] = useState(!!autoEdit);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  useEffect(() => {
    if (autoEdit) update(id, { autoEdit: undefined });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!editing) return;
    ref.current?.focus();
    ref.current?.select();
  }, [editing]);

  const finish = (value: string) => {
    setEditing(false);
    if (value !== text) update(id, { text: value });
  };
  const props = {
    ref,
    className: `${className} element-input nodrag nowheel`,
    defaultValue: text,
    placeholder,
    onBlur: (e: React.FocusEvent<HTMLTextAreaElement | HTMLInputElement>) => finish(e.currentTarget.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape" || (e.key === "Enter" && (!multiline || e.metaKey))) e.currentTarget.blur();
    },
  };

  if (editing) return multiline ? <textarea {...props} /> : <input {...props} />;
  return (
    <span className={`${className}${text ? "" : " placeholder"}`} onDoubleClick={() => setEditing(true)}>
      {text || placeholder}
    </span>
  );
}

/**
 * A titled area that groups cards, like a FigJam section. Only its title and resize handles
 * take the pointer, so a drag inside it still draws a selection box. Moving it moves the cards
 * inside it (see BoardCanvas).
 */
export function FrameNode({ id, data, selected }: NodeProps<FrameNodeType>) {
  return (
    <div className={`frame${selected ? " selected" : ""}`} data-color={data.color ?? "gray"}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={80} color="var(--select)" />
      <EditableText
        id={id}
        text={data.text ?? ""}
        autoEdit={data.autoEdit}
        placeholder="Frame"
        multiline={false}
        className="frame-title"
      />
    </div>
  );
}

/** Free text. Width is set by the user; the node's height follows the text. */
export function TextNode({ id, data, selected, height }: NodeProps<TextNodeType>) {
  const { updateNode } = useReactFlow();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const h = Math.ceil(el.scrollHeight);
      if (h && h !== height) updateNode(id, { height: h });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.firstElementChild ?? el);
    return () => ro.disconnect();
  });
  return (
    <div
      ref={ref}
      className={`text-element${selected ? " selected" : ""}`}
      data-color={data.color}
      style={{ fontSize: data.size ?? 20 }}
    >
      {selected && (
        <>
          <NodeResizeControl position="left" resizeDirection="horizontal" minWidth={40} className="text-resize" />
          <NodeResizeControl position="right" resizeDirection="horizontal" minWidth={40} className="text-resize" />
        </>
      )}
      <EditableText id={id} text={data.text ?? ""} autoEdit={data.autoEdit} placeholder="Type something" className="text-body" />
    </div>
  );
}

const SHAPE_PATH: Record<ShapeKind, React.ReactNode> = {
  rect: <rect x="1" y="1" width="98" height="98" rx="4" vectorEffect="non-scaling-stroke" />,
  ellipse: <ellipse cx="50" cy="50" rx="49" ry="49" vectorEffect="non-scaling-stroke" />,
  diamond: <path d="M50 1 99 50 50 99 1 50z" vectorEffect="non-scaling-stroke" />,
};

/** Rectangle, ellipse or diamond with a centred label; connectors can attach to it. */
export function ShapeNode({ id, data, selected }: NodeProps<ShapeNodeType>) {
  return (
    <div className={`shape${selected ? " selected" : ""}`} data-color={data.color ?? "blue"}>
      <NodeResizer isVisible={selected} minWidth={40} minHeight={40} color="var(--select)" />
      <svg className="shape-fill" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {SHAPE_PATH[data.shape ?? "rect"]}
      </svg>
      <EditableText id={id} text={data.text ?? ""} autoEdit={data.autoEdit} placeholder="" className="shape-text" />
      {SIDES.map(([side, pos]) => (
        <Handle key={side} id={side} type="source" position={pos} className="card-handle" />
      ))}
    </div>
  );
}

/** Colour swatches shared by the element panel and the note inspector. */
export function Swatches({ value, onPick, allowNone }: { value?: string; onPick: (c: Color | null) => void; allowNone?: boolean }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {allowNone && (
        <button
          className={`swatch none${value ? "" : " active"}`}
          role="radio"
          aria-checked={!value}
          aria-label="No colour"
          data-tip="Default"
          onClick={() => onPick(null)}
        />
      )}
      {COLORS.map((c) => (
        <button
          key={c}
          className={`swatch${value === c ? " active" : ""}`}
          data-color={c}
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          data-tip={c[0].toUpperCase() + c.slice(1)}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}

const SHAPES: { shape: ShapeKind; label: string }[] = [
  { shape: "rect", label: "Rectangle" },
  { shape: "ellipse", label: "Ellipse" },
  { shape: "diamond", label: "Diamond" },
];

const KIND_LABEL = { frame: "Frame", text: "Text", shape: "Shape" } as const;

/** Right panel for one selected frame, text or shape. */
export function ElementPanel({
  kind,
  data,
  onChange,
  onFit,
}: {
  kind: "frame" | "text" | "shape";
  data: ElementData;
  onChange: (patch: Partial<ElementData>) => void;
  /** Frames only: shrink or grow the frame around the cards inside it. */
  onFit?: () => void;
}) {
  return (
    <section className="panel-section">
      <p className="panel-title">{KIND_LABEL[kind]}</p>
      {kind === "frame" && (
        <label className="field">
          <span className="field-label">Title</span>
          <input
            className="text-input"
            key={data.text}
            defaultValue={data.text ?? ""}
            placeholder="Frame"
            onBlur={(e) => e.currentTarget.value !== (data.text ?? "") && onChange({ text: e.currentTarget.value })}
            onKeyDown={(e) => !e.nativeEvent.isComposing && e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
      )}
      {kind === "shape" && (
        <div className="field">
          <span className="field-label">Shape</span>
          <div className="icon-row">
            {SHAPES.map((s) => (
              <button
                key={s.shape}
                className={`icon-btn wide${(data.shape ?? "rect") === s.shape ? " active" : ""}`}
                aria-pressed={(data.shape ?? "rect") === s.shape}
                onClick={() => onChange({ shape: s.shape })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {kind === "text" && (
        <div className="field">
          <span className="field-label">Size</span>
          <div className="icon-row">
            {TEXT_SIZES.map((s) => (
              <button
                key={s.size}
                className={`icon-btn${(data.size ?? 20) === s.size ? " active" : ""}`}
                aria-pressed={(data.size ?? 20) === s.size}
                aria-label={`Text size ${s.label}`}
                onClick={() => onChange({ size: s.size })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="field">
        <span className="field-label">Colour</span>
        <Swatches
          value={data.color}
          allowNone={kind === "text"}
          onPick={(c) => onChange({ color: c ?? undefined })}
        />
      </div>
      {onFit && (
        <button onClick={onFit}>Fit frame to contents</button>
      )}
      <p className="muted small">
        {kind === "frame"
          ? "Moving a frame moves the cards inside it. Drag inside it to select cards."
          : "Double-click to edit the text."}
      </p>
    </section>
  );
}
