import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../shared/bridge.ts';
import type { LocalEvent } from '../../../../packages/contracts/src/local-runtime.ts';

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(`interview:${channel}`, ...args) as Promise<T>;

const bridge: DesktopBridge = {
  getVersion: () => invoke('getVersion'),
  getRuntimeStatus: () => invoke('getRuntimeStatus'),
  restartAgent: () => invoke('restartAgent'),
  getDiagnostics: () => invoke('getDiagnostics'),
  onJobEvent(listener: (event: LocalEvent) => void) {
    const wrapped = (_ipcEvent: Electron.IpcRendererEvent, payload: LocalEvent) => {
      listener(payload);
    };
    ipcRenderer.on('interview:job-event', wrapped);
    return () => {
      ipcRenderer.removeListener('interview:job-event', wrapped);
    };
  },

  listRoles: () => invoke('listRoles'),
  listSessions: (options) => invoke('listSessions', options),
  getSession: (sessionId) => invoke('getSession', sessionId),
  createSession: (input) => invoke('createSession', input),
  nextQuestion: (input) => invoke('nextQuestion', input),
  submitAnswer: (input) => invoke('submitAnswer', input),
  completeSession: (input) => invoke('completeSession', input),
  getAnswerPage: (sessionId, options) => invoke('getAnswerPage', sessionId, options),
  getReport: (sessionId, options) => invoke('getReport', sessionId, options),
  getJob: (jobId) => invoke('getJob', jobId),
  cancelJob: (jobId) => invoke('cancelJob', jobId),
  getJobEvents: (jobId, afterSeq) => invoke('getJobEvents', jobId, afterSeq),
  waitForJob: (jobId) => invoke('waitForJob', jobId),

  getHintStatus: (sessionId) => invoke('getHintStatus', sessionId),
  requestHint: (input) => invoke('requestHint', input),

  getProfile: (query) => invoke('getProfile', query),
  getPracticeRecommendations: (query) => invoke('getPracticeRecommendations', query),
  listReflections: (query) => invoke('listReflections', query),

  getLearningStatus: (roleId) => invoke('getLearningStatus', roleId),
  listLearningCandidates: (roleId) => invoke('listLearningCandidates', roleId),
  createLearningAssignment: (input) => invoke('createLearningAssignment', input),
  recordLearningEvent: (input) => invoke('recordLearningEvent', input),
  planLearningRetest: (input) => invoke('planLearningRetest', input),
  pairLearningRetest: (input) => invoke('pairLearningRetest', input),

  getExperimentStatus: (roleId) => invoke('getExperimentStatus', roleId),
  evaluateExperiment: (input) => invoke('evaluateExperiment', input),
  rollbackExperiment: (input) => invoke('rollbackExperiment', input),
  runRsiSandbox: (roleId) => invoke('runRsiSandbox', roleId),

  authorizeLive: (input) => invoke('authorizeLive', input),
  revokeLive: (input) => invoke('revokeLive', input),
  getLiveBudget: (sessionId) => invoke('getLiveBudget', sessionId),

  uploadSpeechWav: (input) => invoke('uploadSpeechWav', input),
  startAsr: (input) => invoke('startAsr', input),
  getSpeechTask: (jobId) => invoke('getSpeechTask', jobId),
  confirmSpeech: (input) => invoke('confirmSpeech', input),
  retrySpeechAnswer: (input) => invoke('retrySpeechAnswer', input),
  startTts: (input) => invoke('startTts', input),
  readTtsAudio: (jobId) => invoke('readTtsAudio', jobId),
  releaseSpeechAudio: (input) => invoke('releaseSpeechAudio', input),
  authorizeSpeech: (input) => invoke('authorizeSpeech', input),
  revokeSpeech: (input) => invoke('revokeSpeech', input),
  getSpeechBudget: (sessionId) => invoke('getSpeechBudget', sessionId),

  isVaultAvailable: () => invoke('isVaultAvailable'),
  listCredentials: () => invoke('listCredentials'),
  saveCredential: (input) => invoke('saveCredential', input),
  deleteCredential: (ref) => invoke('deleteCredential', ref),

  getApiHealth: (apiUrl) => invoke('getApiHealth', apiUrl),
  getAccountState: () => invoke('getAccountState'),
  setApiUrl: (apiUrl) => invoke('setApiUrl', apiUrl),
  login: (input) => invoke('login', input),
  refreshAuth: () => invoke('refreshAuth'),
  logout: () => invoke('logout'),
  getLatestContentRelease: (roleId) => invoke('getLatestContentRelease', roleId),
  submitFeedback: (input) => invoke('submitFeedback', input),
  pickAndVerifyContentPack: (roleId) => invoke('pickAndVerifyContentPack', roleId),

  getRpgMeta: () => invoke('getRpgMeta'),
  updateRpgPrefs: (patch) => invoke('updateRpgPrefs', patch),
  tagSession: (sessionId, tag) => invoke('tagSession', sessionId, tag),
  grantCoins: (input) => invoke('grantCoins', input),
  redeemCoins: (input) => invoke('redeemCoins', input),
};

contextBridge.exposeInMainWorld('interview', Object.freeze(bridge));
