import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  NodeResizer,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  getBezierPath,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ExternalLink,
  Eye,
  FilePlus,
  FolderPlus,
  Maximize2,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type SaveCanvasEdgeInput, type SaveCanvasNodeInput } from "@/lib/ipc";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { FileTypeIcon } from "@/components/FileTypeIcon";

function fileNameOf(p: string) {
  return p.split(/[\\/]/).pop() || p;
}

function extOf(p: string) {
  const name = fileNameOf(p);
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

type CanvasNodeData = {
  title?: string;
  text?: string;
  color?: string;
  filePath?: string;
  projectId?: string;
  onPatch?: (id: string, patch: Record<string, unknown>) => void;
  onDelete?: (id: string) => void;
};

type CanvasEdgeData = {
  label?: string;
  onRename?: (id: string, label: string) => void;
};

function NoteCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const bg = data.color || "#fef9c3";
  return (
    <div
      style={{ backgroundColor: bg }}
      className={`group relative min-w-[180px] rounded-xl border p-2.5 text-[#37352f] shadow-sm transition-shadow ${
        selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30 shadow-md" : "border-black/10"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      <div className="mb-1 flex items-center justify-between gap-1">
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="便签标题"
          className="nodrag min-w-0 flex-1 bg-transparent text-xs font-semibold outline-none placeholder:text-black/35"
        />
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 rounded p-0.5 text-black/45 hover:bg-black/10 hover:text-red-600 cursor-pointer"
          title="删除卡片"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
      <textarea
        rows={3}
        value={data.text ?? ""}
        onChange={(e) => data.onPatch?.(id, { text: e.target.value })}
        placeholder="输入备注内容…"
        className="nodrag w-full resize-none bg-transparent text-[11.5px] leading-relaxed outline-none placeholder:text-black/35"
      />
      <div className="mt-1 flex items-center gap-1">
        {["#fef9c3", "#dbeafe", "#dcfce7", "#fce7f3", "#f3f4f6"].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => data.onPatch?.(id, { color: c })}
            style={{ backgroundColor: c }}
            className={`nodrag size-3 rounded-full border cursor-pointer ${
              bg === c ? "border-black/60 scale-110" : "border-black/15"
            }`}
            title="切换颜色"
          />
        ))}
      </div>
    </div>
  );
}

function FileCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const path = data.filePath ?? "";
  const name = data.title || fileNameOf(path);
  const ext = extOf(path);

  return (
    <div
      onDoubleClick={() => path && ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
      className={`group relative w-56 rounded-xl border bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-sm ${
        selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30" : "border-[var(--border-subtle)]"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      <div className="flex items-start gap-2.5">
        <FileTypeIcon ext={ext} className="size-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold" title={path}>
            {name}
          </div>
          <div className="truncate text-[10.5px] text-[var(--text-muted)]" title={path}>
            {path}
          </div>
        </div>
      </div>

      <div className="nodrag mt-2.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              path &&
              setPreviewTarget(
                { name, path, isDir: false, size: 0, modified: null, ext },
                data.projectId
              )
            }
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
          >
            <Eye className="size-3" />
            预览
          </button>
          <button
            type="button"
            onClick={() => path && ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ExternalLink className="size-3" />
            打开
          </button>
        </div>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="rounded p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="移除卡片"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
    </div>
  );
}

function TopicGroupNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  return (
    <div
      className={`group relative h-full w-full rounded-2xl border-2 border-dashed bg-[var(--accent-soft)]/25 p-3 ${
        selected ? "border-[var(--accent)]" : "border-[var(--border-strong)]"
      }`}
    >
      <NodeResizer isVisible={selected} minWidth={220} minHeight={140} />
      <div className="flex items-center justify-between gap-2">
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="主题分组名称"
          className="nodrag rounded bg-[var(--bg-surface)]/85 px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)] outline-none"
        />
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 rounded p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="删除分组"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
    </div>
  );
}

function EditableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<Edge<CanvasEdgeData>>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(data?.label ?? ""));

  useEffect(() => {
    setVal(String(data?.label ?? ""));
  }, [data?.label]);

  const commit = () => {
    setEditing(false);
    data?.onRename?.(id, val.trim());
  };

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="nodrag nopan"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setEditing(true);
          }}
        >
          {editing ? (
            <input
              autoFocus
              value={val}
              onChange={(e) => setVal(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") setEditing(false);
              }}
              className="w-28 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-center text-[11px] shadow outline-none"
            />
          ) : data?.label ? (
            <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] shadow-xs cursor-text">
              {data.label}
            </div>
          ) : (
            <div
              title="双击添加连线标签"
              className="size-3 rounded-full bg-transparent hover:bg-[var(--accent)]/30 cursor-text"
            />
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const NODE_TYPES: NodeTypes = {
  note: NoteCardNode as unknown as NodeTypes[string],
  file: FileCardNode as unknown as NodeTypes[string],
  group: TopicGroupNode as unknown as NodeTypes[string],
};

const EDGE_TYPES: EdgeTypes = {
  editable: EditableEdge as unknown as EdgeTypes[string],
};

function CanvasInner({ projectId }: { projectId: string }) {
  const { fitView, screenToFlowPosition } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CanvasNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<CanvasEdgeData>>([]);
  const [loaded, setLoaded] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const hydratingRef = useRef(true);

  const patchNodeData = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      setNodes((nds) =>
        nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
      );
    },
    [setNodes]
  );

  const deleteNodeById = useCallback(
    (id: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    },
    [setNodes, setEdges]
  );

  const renameEdgeById = useCallback(
    (id: string, label: string) => {
      setEdges((eds) =>
        eds.map((e) => (e.id === id ? { ...e, label, data: { ...e.data, label } } : e))
      );
    },
    [setEdges]
  );

  // Load canvas snapshot
  useEffect(() => {
    let cancelled = false;
    hydratingRef.current = true;
    setLoaded(false);

    ipc
      .canvasLoad(projectId)
      .then((snap) => {
        if (cancelled) return;
        const loadedNodes: Node<CanvasNodeData>[] = snap.nodes.map((n) => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(n.dataJson);
          } catch {
            parsed = {};
          }
          return {
            id: n.id,
            type: n.kind === "file" || n.kind === "group" ? n.kind : "note",
            position: { x: n.x, y: n.y },
            parentId: n.parentGroupId ?? undefined,
            zIndex: n.zIndex,
            style:
              n.width || n.height
                ? { width: n.width ?? undefined, height: n.height ?? undefined }
                : n.kind === "group"
                ? { width: 380, height: 260 }
                : undefined,
            data: {
              ...parsed,
              projectId,
              onPatch: patchNodeData,
              onDelete: deleteNodeById,
            },
          };
        });

        const loadedEdges: Edge<CanvasEdgeData>[] = snap.edges.map((e) => ({
          id: e.id,
          source: e.sourceId,
          target: e.targetId,
          type: "editable",
          label: e.label,
          markerEnd: { type: MarkerType.ArrowClosed },
          data: { label: e.label, onRename: renameEdgeById },
        }));

        setNodes(loadedNodes);
        setEdges(loadedEdges);
        setLoaded(true);
        window.setTimeout(() => {
          hydratingRef.current = false;
        }, 80);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(`加载画布失败：${err}`);
          setLoaded(true);
          hydratingRef.current = false;
        }
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [projectId, setNodes, setEdges, patchNodeData, deleteNodeById, renameEdgeById]);

  // Debounced auto-save
  useEffect(() => {
    if (!loaded || hydratingRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const saveNodes: SaveCanvasNodeInput[] = nodes.map((n) => {
        const cleanData: Record<string, unknown> = {
          title: n.data.title,
          text: n.data.text,
          color: n.data.color,
          filePath: n.data.filePath,
        };
        return {
          id: n.id,
          kind: n.type ?? "note",
          x: n.position.x,
          y: n.position.y,
          width: typeof n.style?.width === "number" ? n.style.width : n.measured?.width ?? null,
          height: typeof n.style?.height === "number" ? n.style.height : n.measured?.height ?? null,
          dataJson: JSON.stringify(cleanData),
          parentGroupId: n.parentId ?? null,
          zIndex: n.zIndex ?? (n.type === "group" ? -1 : 1),
        };
      });
      const saveEdges: SaveCanvasEdgeInput[] = edges.map((e) => ({
        id: e.id,
        sourceId: e.source,
        targetId: e.target,
        label: String(e.data?.label ?? e.label ?? ""),
        styleJson: "{}",
      }));
      ipc.canvasSave(projectId, saveNodes, saveEdges).catch(() => {});
    }, 550);
  }, [nodes, edges, loaded, projectId]);

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            type: "editable",
            markerEnd: { type: MarkerType.ArrowClosed },
            data: { label: "", onRename: renameEdgeById },
          },
          eds
        )
      );
    },
    [setEdges, renameEdgeById]
  );

  const centerPos = () =>
    screenToFlowPosition({ x: window.innerWidth * 0.52, y: window.innerHeight * 0.45 });

  const addNoteCard = () => {
    const pos = centerPos();
    const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "note",
        position: { x: pos.x - 100, y: pos.y - 60 },
        zIndex: 2,
        data: {
          title: "新便签",
          text: "",
          color: "#fef9c3",
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
    ]);
  };

  const addFileCard = async () => {
    const picked = await ipc.pickFile("选择要放入画布的文件");
    if (!picked) return;
    const pos = centerPos();
    const id = `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "file",
        position: { x: pos.x - 110, y: pos.y - 45 },
        zIndex: 2,
        data: {
          title: fileNameOf(picked),
          filePath: picked,
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
    ]);
  };

  const addTopicGroup = () => {
    const pos = centerPos();
    const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      {
        id,
        type: "group",
        position: { x: pos.x - 190, y: pos.y - 130 },
        style: { width: 380, height: 260 },
        zIndex: -1,
        data: {
          title: "主题分组",
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
      ...nds,
    ]);
  };

  const clearCanvas = () => {
    if (!window.confirm("确定清空当前项目的画布吗？所有便签与连线将被移除（不会删除本地文件）。")) {
      return;
    }
    setNodes([]);
    setEdges([]);
  };

  const nodeTypes = useMemo(() => NODE_TYPES, []);
  const edgeTypes = useMemo(() => EDGE_TYPES, []);

  return (
    <div className="h-full w-full bg-[var(--bg-canvas)]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        fitView
        deleteKeyCode={["Delete", "Backspace"]}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        <Controls />
        <MiniMap zoomable pannable />
        <Panel position="top-left">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-1.5 shadow-sm backdrop-blur-xs">
            <Button size="sm" variant="outline" onClick={addNoteCard}>
              <StickyNote className="size-3.5 text-amber-500" />
              便签卡片
            </Button>
            <Button size="sm" variant="outline" onClick={addFileCard}>
              <FilePlus className="size-3.5 text-blue-500" />
              文件卡片
            </Button>
            <Button size="sm" variant="outline" onClick={addTopicGroup}>
              <FolderPlus className="size-3.5 text-purple-500" />
              主题分组
            </Button>
            <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <Button size="sm" variant="ghost" onClick={() => fitView({ padding: 0.2 })}>
              <Maximize2 className="size-3.5" />
              适应视图
            </Button>
            <Button size="sm" variant="ghost" onClick={clearCanvas} className="text-red-500 hover:bg-red-500/10">
              <Trash2 className="size-3.5" />
              清空画布
            </Button>
          </div>
        </Panel>
        <Panel position="bottom-left">
          <div className="rounded-lg bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[10.5px] text-[var(--text-muted)] shadow-xs">
            提示：拖动圆点连接节点 · 双击连线编辑标签 · 自动保存到本地
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function ProjectCanvas({ projectId }: { projectId: string }) {
  return (
    <ReactFlowProvider>
      <CanvasInner projectId={projectId} />
    </ReactFlowProvider>
  );
}
