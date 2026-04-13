export type DevAssistantTaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration';

export type DeveloperAssistantConfig = {
  enabled: boolean;
  model: string;
  apiKey: string;
  baseUrl: string;
  projectRoot: string;
  maxFiles: number;
  maxFileChars: number;
  requestTimeoutMs: number;
  safeMode: boolean;
  includeProjectTree: boolean;
  maxDiscoveryCandidates: number;
};

export type DevAssistantRunInput = {
  taskType: DevAssistantTaskType;
  prompt: string;
  selectedFiles?: string[];
  errorText?: string;
  includeProjectTree?: boolean;
  overrideConfig?: Partial<DeveloperAssistantConfig>;
};

export type DevAssistantDiscoverInput = {
  taskType: DevAssistantTaskType;
  prompt: string;
  selectedFiles?: string[];
  overrideConfig?: Partial<DeveloperAssistantConfig>;
};

export type DevAssistantFileOutput = {
  path: string;
  action: 'create' | 'update' | 'delete' | 'note';
  content: string;
};

export type DevAssistantResult = {
  summary: string;
  currentState: string[];
  gaps: string[];
  selectedPhase: string;
  filesToUpdate: string[];
  implementation: DevAssistantFileOutput[];
  verificationSteps: string[];
  risks: string[];
  meta: {
    taskType: DevAssistantTaskType;
    projectRoot: string;
    selectedFiles: string[];
    usedModel: string;
    usedSafeMode: boolean;
    promptChars: number;
  };
  rawText?: string;
};

export type DevAssistantProjectOverview = {
  projectRoot: string;
  packageName: string;
  scripts: string[];
  moduleFiles: string[];
  migrationFiles: string[];
  docsFiles: string[];
  notes: string[];
};

export type DevAssistantDiscoveryCandidate = {
  path: string;
  score: number;
  reasons: string[];
  matchedTerms: string[];
  preview: string;
  alreadySelected: boolean;
};

export type DevAssistantDiscoveryResult = {
  summary: string;
  normalizedTerms: string[];
  candidates: DevAssistantDiscoveryCandidate[];
  recommendedSelection: string[];
  maxSelectableFiles: number;
  excludedPatterns: string[];
};
