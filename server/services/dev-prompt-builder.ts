import type { DevAssistantProjectOverview, DevAssistantRunInput } from '../types/dev-assistant.types.js';

export class DevPromptBuilder {
  buildSystemPrompt() {
    return [
      'You are a senior software engineer working inside the existing DAMAN POS codebase.',
      'Respond in Arabic unless a file format requires code or JSON.',
      'Never rebuild the project from scratch.',
      'Only propose bounded changes consistent with Electron + React + TypeScript + Node + SQLite.',
      'Never propose auto-apply, silent DB edits, production secrets exposure, or broad refactors without explicit need.',
      'Return valid JSON only with keys: summary,currentState,gaps,selectedPhase,filesToUpdate,implementation,verificationSteps,risks.',
      'Each of currentState,gaps,verificationSteps,risks must be an array of plain strings. Never return objects inside these arrays.',
      'implementation must be an array of objects with keys path,action,content.',
      'Keep output tightly scoped to one task only.'
    ].join(' ');
  }

  buildUserPrompt(input: {
    request: DevAssistantRunInput;
    overview: DevAssistantProjectOverview;
    projectTree?: string;
    fileContexts: Array<{ path: string; size: number; truncated: boolean; content: string }>;
    safeMode: boolean;
  }) {
    const { request, overview, projectTree, fileContexts, safeMode } = input;
    return [
      `TASK_TYPE: ${request.taskType}`,
      `SAFE_MODE: ${safeMode ? 'ON' : 'OFF'}`,
      'PROJECT_OVERVIEW:',
      JSON.stringify(overview, null, 2),
      projectTree ? `PROJECT_TREE:\n${projectTree}` : 'PROJECT_TREE: omitted',
      request.errorText?.trim() ? `ERROR_LOG:\n${request.errorText.trim()}` : 'ERROR_LOG: none',
      `USER_REQUEST:\n${request.prompt.trim()}`,
      'SELECTED_FILE_CONTEXTS:',
      ...fileContexts.flatMap((file) => [
        `FILE: ${file.path} | size=${file.size} | truncated=${file.truncated}`,
        '```',
        file.content,
        '```'
      ]),
      'RULES:',
      '- Write the explanation fields in Arabic.',
      '- Keep currentState,gaps,verificationSteps,risks as string arrays only, with no nested objects.',
      '- Do not invent files unless needed.',
      '- Prefer updating the listed files.',
      '- If information is insufficient, say so in risks instead of guessing.',
      '- For patch proposals, include full replacement content for each changed file.',
      '- For audit tasks, implementation can contain note entries with action="note" and concise content.',
      '- Keep filesToUpdate aligned with implementation paths.',
      '- Do not claim a vulnerability unless you point to concrete code evidence inside the supplied files.'
    ].join('\n\n');
  }
}
