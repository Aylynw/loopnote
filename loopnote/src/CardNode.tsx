import { useEffect } from "react";
import { Handle, NodeResizer, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { assetSrc, useItems, type Item } from "./items";
import { DocCard } from "./DocCard";
import { LinkCard } from "./LinkCard";
import { NoteCard } from "./NoteCard";
import { VideoCard } from "./VideoCard";

/** autoEdit is transient: a new note opens in edit mode. Only `item` is saved. */
const SIDES = [
  ["top", Position.Top],
  ["right", Position.Right],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
] as const;

export type CardNodeType = Node<{ item: string; autoEdit?: boolean }, "card">;

const keepsAspect = (item?: Item) => !!item && item.type !== "note";

type BodyProps = { item?: Item; library: string; autoEdit?: boolean; selected: boolean };

function CardBody({ item, library, autoEdit, selected }: BodyProps) {
  if (!item) return <span className="card-label">Original not found</span>;
  if ((item.type === "image" || item.type === "gif") && item.file) {
    return <img className="card-media" src={assetSrc(library, item.file)} alt="" draggable={false} />;
  }
  if (item.type === "note") return <NoteCard item={item} autoEdit={autoEdit} />;
  if (item.type === "link") return <LinkCard item={item} selected={selected} />;
  if (item.type === "video" && item.file) return <VideoCard item={item} />;
  if ((item.type === "psd" || item.type === "ai" || item.type === "pdf") && item.file) return <DocCard item={item} />;
  return <span className="card-label">{item.type}</span>;
}

export function CardNode({ id, data, selected }: NodeProps<CardNodeType>) {
  const { library, items } = useItems();
  const { updateNodeData } = useReactFlow();
  // A new note opens in edit mode once; clear the flag so scrolling it back into view does not.
  useEffect(() => {
    if (data.autoEdit) updateNodeData(id, { autoEdit: undefined });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const item = items.get(data.item);
  return (
    <div className={`card${selected ? " selected" : ""}`}>
      <NodeResizer
        isVisible={selected}
        minWidth={60}
        minHeight={40}
        keepAspectRatio={keepsAspect(item)}
        color="var(--select)"
      />
      <CardBody item={item} library={library} autoEdit={data.autoEdit} selected={!!selected} />
      {/* Connector dots on every side; with ConnectionMode.Loose each one can start or end a connector. */}
      {SIDES.map(([side, pos]) => (
        <Handle key={side} id={side} type="source" position={pos} className="card-handle" />
      ))}
    </div>
  );
}
