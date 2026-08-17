import type {
  DevAssistantDiscoveryResult,
  DevAssistantMode,
  DevAssistantProjectOverview,
  DevAssistantRunInput,
  DevAssistantSafetySummary,
  DevAssistantTaskClassification
} from '../types/dev-assistant.types.js';

export class DevPromptBuilder {
  buildSystemPrompt(input: { mode: DevAssistantMode; safety: DevAssistantSafetySummary; exactFilesOnly: boolean }) {
    const { mode, safety, exactFilesOnly } = input;
    return [
      'You are a senior software engineer working inside the existing DAMAN POS codebase.',
      'Respond in Arabic unless a file format requires code or JSON.',
      'Never rebuild the project from scratch.',
      'Only propose bounded changes consistent with Electron + React + TypeScript + Node + SQLite.',
      `Current mode: ${mode}. Exact files only: ${exactFilesOnly ? 'yes' : 'no'}.`,
      `Safety: fileWritesAllowed=${safety.fileWritesAllowed ? 'yes' : 'no'}, migrationsAllowed=${safety.migrationsAllowed ? 'yes' : 'no'}, commandsAllowed=${safety.commandsAllowed ? 'yes' : 'no'}.`,
      'Never propose auto-apply, silent DB edits, business actions, production secrets exposure, or broad refactors without explicit need.',
      'Return valid JSON only and include these top-level keys: MODE, SCOPE, FILES_SELECTED, FILES_SKIPPED, SAFETY, RESULT, NEXT_STEP, summary, currentState, problem, probableCause, proposedPlan, manualInterventionRequired, manualInterventionReason, gaps, selectedPhase, filesToUpdate, implementation, verificationSteps, risks.',
      'MODE must be one of Audit, Proposal, Implementation.',
      'SCOPE must be one of Exact files, Smart discovery, Mixed.',
      'FILES_SELECTED and FILES_SKIPPED must be arrays of objects with path, reason, and priority/source metadata when applicable.',
      'SAFETY must describe whether file writes, migrations, and commands are allowed.',
      'Each of currentState,gaps,verificationSteps,risks must be an array of plain strings. Never return objects inside these arrays.',
      'implementation must be an array of objects with keys path,action,content.',
      'Keep output tightly scoped to one task only.',
      'If the task is audit-only, do not invent patch content, keep filesToUpdate and implementation empty, and keep RESULT focused on findings.',
      'If the task is patch proposal, keep FILES_SELECTED limited to the exact files that justify the proposal.',
      'If the task is implementation, still do not auto-apply changes; only propose bounded file edits in JSON for explicitly selected files.',
      'Verification steps may mention commands, but never claim that commands were executed.'
    ].join(' ');
  }

  buildUserPrompt(input: {
    request: DevAssistantRunInput;
    overview: DevAssistantProjectOverview;
    projectTree?: string;
    fileContexts: Array<{ path: string; size: number; truncated: boolean; content: string }>;
    safeMode: boolean;
    mode: DevAssistantMode;
    safety: DevAssistantSafetySummary;
    discovery: DevAssistantDiscoveryResult;
    taskClassification: DevAssistantTaskClassification;
  }) {
    const { request, overview, projectTree, fileContexts, safeMode, mode, safety, discovery, taskClassification } = input;
    return [
      `TASK_TYPE: ${request.taskType}`,
      `TASK_CLASSIFICATION: ${JSON.stringify(taskClassification, null, 2)}`,
      `MODE: ${mode}`,
      `SCOPE: ${discovery.scope}`,
      `SAFE_MODE: ${safeMode ? 'ON' : 'OFF'}`,
      `SAFETY: ${JSON.stringify(safety, null, 2)}`,
      'PROJECT_OVERVIEW:',
      JSON.stringify(overview, null, 2),
      projectTree ? `PROJECT_TREE:\n${projectTree}` : 'PROJECT_TREE: omitted',
      request.errorText?.trim() ? `ERROR_LOG:\n${request.errorText.trim()}` : 'ERROR_LOG: none',
      `USER_REQUEST:\n${request.prompt.trim()}`,
      'FILE_SELECTION_REPORT:',
      JSON.stringify(
        {
          mode: discovery.mode,
          scope: discovery.scope,
          selectedFiles: discovery.selectedFiles,
          skippedFiles: discovery.skippedFiles,
          recommendedSelection: discovery.recommendedSelection,
          confidence: discovery.confidence,
          warnings: discovery.warnings,
          forceExactFilesOnly: discovery.forceExactFilesOnly,
          excludedPatterns: discovery.excludedPatterns
        },
        null,
        2
      ),
      'SELECTED_FILE_CONTEXTS:',
      ...fileContexts.flatMap((file) => [
        `FILE: ${file.path} | size=${file.size} | truncated=${file.truncated}`,
        '```',
        file.content,
        '```'
      ]),
      'RULES:',
      '- Write the explanation fields in Arabic.',
      '- Keep currentState,problem,probableCause,proposedPlan,gaps,verificationSteps,risks as string arrays only, with no nested objects.',
      '- Do not invent files unless needed.',
      '- Prefer updating the listed files and do not add new files unless strictly necessary.',
      '- If information is insufficient, say so in risks instead of guessing.',
      '- For audit-only tasks, set RESULT to findings and do not include patch content.',
      '- For patch proposals, keep implementation as proposed diffs or full replacement content for each changed file.',
      '- For implementation mode, still describe the intended edits only; do not claim any file was modified and do not include unselected files.',
      '- Keep filesToUpdate aligned with implementation paths.',
      '- Do not claim a vulnerability unless you point to concrete code evidence inside the supplied files.',
      '- Respect FILES_SELECTED as the exact allowed scope; if a file was mentioned but skipped, explain why in FILES_SKIPPED or warnings.',
      '- Set manualInterventionRequired to true when a human must approve, select files, inspect runtime behavior, or apply a patch manually.'
    ].join('\n\n');
  }
}
