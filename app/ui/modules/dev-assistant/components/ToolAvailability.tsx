// Presentational-only. Renders the static dev-tools catalog grouped by capability with
// availability + risk badges. Optionally overlays read-only runtime availability (Phase 2):
// if `runtime` is provided it refines each tool's availability/reason by its probe hint;
// if `runtime` is missing or errored, it falls back to the static catalog (no blank screen).
// No execution, no actions, no IPC.
import type { DevAssistantToolAvailability } from '@shared/types/ipc';
import type { DevToolAvailability, DevToolCatalogItem, DevToolGroup, DevToolRisk } from '../dev-tools.catalog';

const AVAILABILITY_LABEL: Record<DevToolAvailability, string> = {
  local: 'محلي',
  online: 'متصل',
  external: 'خارجي',
  unavailable: 'غير متاح'
};

const AVAILABILITY_CLASS: Record<DevToolAvailability, string> = {
  local: 'border-emerald-800 text-emerald-200',
  online: 'border-cyan-800 text-cyan-200',
  external: 'border-indigo-800 text-indigo-200',
  unavailable: 'border-slate-700 text-slate-400'
};

const RISK_LABEL: Record<DevToolRisk, string> = {
  'read-only': 'قراءة فقط',
  'safe-write': 'كتابة آمنة',
  destructive: 'تدميري',
  network: 'شبكة'
};

const RISK_CLASS: Record<DevToolRisk, string> = {
  'read-only': 'border-emerald-800 text-emerald-200',
  'safe-write': 'border-amber-800 text-amber-200',
  destructive: 'border-red-800 text-red-300',
  network: 'border-cyan-800 text-cyan-200'
};

type ResolvedTool = { availability: DevToolAvailability; disabledReason?: string; detected: boolean };

// Pure, read-only resolution of a tool's effective availability from its static catalog
// value plus the runtime overlay. Never throws; defaults to the static value.
function resolveTool(tool: DevToolCatalogItem, runtime?: DevAssistantToolAvailability): ResolvedTool {
  const fallback: ResolvedTool = { availability: tool.availability, disabledReason: tool.disabledReason, detected: false };
  if (!runtime || !tool.probe) return fallback;
  switch (tool.probe.kind) {
    case 'bin': {
      const env = runtime.environment[tool.probe.name];
      if (!env) return fallback;
      return env.available
        ? { availability: tool.availability, disabledReason: tool.disabledReason, detected: true }
        : { availability: 'unavailable', disabledReason: `${tool.probe.name} غير متاح في البيئة.`, detected: true };
    }
    case 'npm-script': {
      const present = runtime.scripts.includes(tool.probe.script);
      if (!runtime.project.rootValid) {
        return { availability: 'unavailable', disabledReason: 'جذر المشروع غير صالح أو package.json غير موجود.', detected: true };
      }
      return present
        ? { availability: tool.availability, disabledReason: tool.disabledReason, detected: true }
        : { availability: 'unavailable', disabledReason: `السكربت "${tool.probe.script}" غير موجود في package.json.`, detected: true };
    }
    case 'config': {
      if (tool.probe.key === 'openai') {
        return runtime.openai.configured
          ? { availability: 'online', disabledReason: undefined, detected: true }
          : { availability: 'unavailable', disabledReason: 'مفتاح OpenAI API غير محفوظ.', detected: true };
      }
      return fallback;
    }
    case 'static':
    default:
      return fallback;
  }
}

export function ToolAvailability({ groups, runtime }: { groups: DevToolGroup[]; runtime?: DevAssistantToolAvailability }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">الأدوات المتاحة</h3>
        <span className="text-[11px] text-slate-500">{runtime ? 'الحالة مكتشفة من البيئة' : 'الحالة الثابتة (تعذّر الاكتشاف)'}</span>
      </div>
      <p className="mb-3 text-xs text-slate-400">عرض للقراءة فقط لقدرات المساعد ومستوى خطورتها. لا يتم تنفيذ أي أداة من هذه القائمة.</p>
      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.capability}>
            <div className="mb-2">
              <div className="text-sm font-bold text-slate-100">{group.label}</div>
              <div className="text-xs text-slate-500">{group.description}</div>
            </div>
            <div className="grid gap-2">
              {group.tools.map((tool) => {
                const resolved = resolveTool(tool, runtime);
                const disabled = resolved.availability === 'unavailable';
                return (
                  <div
                    key={tool.id}
                    className={`rounded-xl border px-3 py-2 ${disabled ? 'border-slate-800 bg-slate-900/40 opacity-70' : 'border-slate-800 bg-slate-900/70'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-100">{tool.label}</span>
                      <span className="flex items-center gap-1">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${AVAILABILITY_CLASS[resolved.availability]}`}>{AVAILABILITY_LABEL[resolved.availability]}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${RISK_CLASS[tool.risk]}`}>{RISK_LABEL[tool.risk]}</span>
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">{tool.description}</div>
                    {disabled && resolved.disabledReason ? (
                      <div className="mt-1 text-xs text-amber-200/80">السبب: {resolved.disabledReason}</div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
