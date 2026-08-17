export type DevAssistantTaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration' | 'refactor' | 'validation';
export type DevAssistantMode = 'audit' | 'proposal' | 'implementation';
export type DevAssistantScope = 'exact_files' | 'smart_discovery' | 'mixed';
export type DevAssistantTaskCategory = 'audit' | 'bug_fix' | 'implementation' | 'refactor' | 'validation' | 'dangerous_blocked';
export type DevAssistantDiscoveryDomain = 'ui' | 'server' | 'electron' | 'shared' | 'scripts' | 'db' | 'docs' | 'root' | 'other';
export type DevAssistantSelectionSource = 'exact_path' | 'filename_exact' | 'manual_pin' | 'smart_discovery' | 'dependency_clue' | 'keyword_match';
export type DevAssistantBuildTarget = 'server' | 'ui' | 'electron';
export type DevAssistantBuildState = 'not_run' | 'passed' | 'failed';
export type DevAssistantGitState = 'not_checked' | 'clean' | 'dirty' | 'staged' | 'error';

export type DevAssistantSafetySummary = {
  fileWritesAllowed: boolean;
  migrationsAllowed: boolean;
  commandsAllowed: boolean;
};

export type DevAssistantSelectedFile = {
  path: string;
  reason: string;
  priority: number;
  source: DevAssistantSelectionSource;
  domain: DevAssistantDiscoveryDomain;
};

export type DevAssistantSkippedFile = {
  path: string;
  reason: string;
  domain: DevAssistantDiscoveryDomain;
};

export type DevAssistantTaskClassification = {
  category: DevAssistantTaskCategory;
  label: string;
  blocked: boolean;
  reason: string;
  recommendedMode: DevAssistantMode;
  risks: string[];
};

export type DevAssistantRootStatus = {
  savedRoot: string;
  detectedRoot: string;
  effectiveRoot: string;
  isSavedRootValid: boolean;
  isUsingDetectedRoot: boolean;
  packageJsonExists: boolean;
  message: string;
};

export type DevAssistantBuildStatus = {
  target: DevAssistantBuildTarget;
  state: DevAssistantBuildState;
  command: string;
  summary: string;
  exitCode?: number | null;
  output?: string;
  ranAt?: string;
};

export type DevAssistantGitStatus = {
  state: DevAssistantGitState;
  summary: string;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  branch?: string;
  output?: string;
  checkedAt?: string;
};

export type DevAssistantValidationStatus = {
  projectRoot: string;
  rootStatus: DevAssistantRootStatus;
  builds: Record<DevAssistantBuildTarget, DevAssistantBuildStatus>;
  git: DevAssistantGitStatus;
  generatedAt: string;
};

export type DevAssistantProjectSummary = {
  projectName: string;
  rootPath: string;
  gitState: DevAssistantGitState;
  servicesCount: number;
  uiModulesCount: number;
  migrationsCount: number;
  packageScriptsCount: number;
  currentSafetyMode: string;
  currentModel: string;
  currentScope: DevAssistantScope;
  detectedRisks: string[];
};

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
  forceExactFilesOnly: boolean;
};

export type DevAssistantRunInput = {
  taskType: DevAssistantTaskType;
  mode?: DevAssistantMode;
  prompt: string;
  selectedFiles?: string[];
  errorText?: string;
  includeProjectTree?: boolean;
  forceExactFilesOnly?: boolean;
  overrideConfig?: Partial<DeveloperAssistantConfig>;
};

export type DevAssistantDiscoverInput = {
  taskType: DevAssistantTaskType;
  mode?: DevAssistantMode;
  prompt: string;
  selectedFiles?: string[];
  forceExactFilesOnly?: boolean;
  overrideConfig?: Partial<DeveloperAssistantConfig>;
};

export type DevAssistantFileOutput = {
  path: string;
  action: 'create' | 'update' | 'delete' | 'note';
  content: string;
};

export type DevAssistantResult = {
  mode: DevAssistantMode;
  scope: DevAssistantScope;
  taskClassification: DevAssistantTaskClassification;
  summary: string;
  currentState: string[];
  gaps: string[];
  problem: string[];
  probableCause: string[];
  proposedPlan: string[];
  manualInterventionRequired: boolean;
  manualInterventionReason: string;
  selectedPhase: string;
  result: string;
  nextStep: string;
  filesToUpdate: string[];
  selectedFilesDetails: DevAssistantSelectedFile[];
  skippedFiles: DevAssistantSkippedFile[];
  safety: DevAssistantSafetySummary;
  warnings: string[];
  implementation: DevAssistantFileOutput[];
  verificationSteps: string[];
  risks: string[];
  meta: {
    taskType: DevAssistantTaskType;
    mode: DevAssistantMode;
    scope: DevAssistantScope;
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
  rootStatus: DevAssistantRootStatus;
  summary: DevAssistantProjectSummary;
  packageName: string;
  scripts: string[];
  moduleFiles: string[];
  migrationFiles: string[];
  docsFiles: string[];
  servicesCount: number;
  uiModulesCount: number;
  migrationsCount: number;
  packageScriptsCount: number;
  detectedRisks: string[];
  notes: string[];
};

export type DevAssistantDiscoveryCandidate = {
  path: string;
  domain: DevAssistantDiscoveryDomain;
  source: DevAssistantSelectionSource;
  score: number;
  reasons: string[];
  matchedTerms: string[];
  preview: string;
  alreadySelected: boolean;
};

export type DevAssistantDiscoveryGroup = {
  domain: DevAssistantDiscoveryDomain;
  label: string;
  candidates: DevAssistantDiscoveryCandidate[];
};

export type DevAssistantDiscoveryResult = {
  mode: DevAssistantMode;
  scope: DevAssistantScope;
  taskClassification: DevAssistantTaskClassification;
  summary: string;
  normalizedTerms: string[];
  candidates: DevAssistantDiscoveryCandidate[];
  groupedCandidates: DevAssistantDiscoveryGroup[];
  recommendedSelection: string[];
  selectedFiles: DevAssistantSelectedFile[];
  skippedFiles: DevAssistantSkippedFile[];
  confidence: number;
  warnings: string[];
  maxSelectableFiles: number;
  excludedPatterns: string[];
  forceExactFilesOnly: boolean;
};
