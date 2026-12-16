import { MEDICAL_100_QUESTIONS } from './data/medical100Questions';
import {
  MEDICAL_EXAM_CONFIG,
  computePercentile,
  evaluateMedicalExam,
  formatExamClock,
  sortLeaderboard,
  summarizeLeaderboard,
} from './utils/medicalExamLogic';

declare global {
  interface Window {
    __MERIDIAN_MEDICAL_100__?: {
      config: typeof MEDICAL_EXAM_CONFIG;
      questions: typeof MEDICAL_100_QUESTIONS;
      evaluateMedicalExam: typeof evaluateMedicalExam;
      formatExamClock: typeof formatExamClock;
      computePercentile: typeof computePercentile;
      sortLeaderboard: typeof sortLeaderboard;
      summarizeLeaderboard: typeof summarizeLeaderboard;
    };
    __onMeridianMedicalExamReady?: () => void;
  }
}

window.__MERIDIAN_MEDICAL_100__ = {
  config: MEDICAL_EXAM_CONFIG,
  questions: MEDICAL_100_QUESTIONS,
  evaluateMedicalExam,
  formatExamClock,
  computePercentile,
  sortLeaderboard,
  summarizeLeaderboard,
};

if (typeof window.__onMeridianMedicalExamReady === 'function') {
  window.__onMeridianMedicalExamReady();
}
