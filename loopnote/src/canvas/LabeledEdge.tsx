import { useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";

export type LabeledEdgeType = Edge<{ label: string }, "labeled">;

/** Elbow connector (FigJam's default) with an optional label. Double-click to edit the label. */
export function LabeledEdge(props: EdgeProps<LabeledEdgeType>) {
  const { id, data, selected, markerEnd } = props;
  const { updateEdgeData } = useReactFlow();
  const [editing, setEditing] = useState(false);
  const [path, labelX, labelY] = getSmoothStepPath({ ...props, borderRadius: 10 });
  const label = data?.label ?? "";

  function commit(value: string) {
    setEditing(false);
    if (value.trim() !== label) updateEdgeData(id, { label: value.trim() });
  }

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={18} />
      <EdgeLabelRenderer>
        <div
          className={`edge-label nodrag nopan${selected ? " selected" : ""}${label || editing ? "" : " empty"}`}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          onDoubleClick={() => setEditing(true)}
          title={label ? undefined : "Double-click to add a label"}
        >
          {editing ? (
            <input
              className="edge-label-input"
              defaultValue={label}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => commit(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setEditing(false);
              }}
            />
          ) : (
            label
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
