import {
  RemoteConfigValues,
  SensorFeatures,
  SensorSummaryPayload,
} from '../types/orangebox';

export type TelemetryScenarioKind =
  | 'cruise'
  | 'turbulence'
  | 'drop'
  | 'impact'
  | 'decompression';

export interface SimulatedTelemetryFrame {
  scenario: TelemetryScenarioKind;
  summary: SensorSummaryPayload;
  features: SensorFeatures;
}

export interface PassengerSeed {
  deviceId: string;
  seat: string;
  name: string;
  bloodType: string;
  emergencyContact: string;
  optedIn: boolean;
}

export const DEFAULT_FLIGHT_ID = 'SIM482-2026-12-01';

export const PASSENGER_SEEDS: PassengerSeed[] = [
  {
    deviceId: 'dev_7f3a',
    seat: '14C',
    name: 'Nadia Al-Mansoor',
    bloodType: 'O+',
    emergencyContact: '+1-555-0143',
    optedIn: true,
  },
  {
    deviceId: 'dev_91bc',
    seat: '14A',
    name: 'Lucas Moreau',
    bloodType: 'A+',
    emergencyContact: '+33-6-12-34-56-78',
    optedIn: true,
  },
  {
    deviceId: 'dev_42e1',
    seat: '14B',
    name: 'Maya Chen',
    bloodType: 'B+',
    emergencyContact: '+1-555-0189',
    optedIn: true,
  },
  {
    deviceId: 'dev_8d04',
    seat: '15C',
    name: 'Tariq Hassan',
    bloodType: 'AB+',
    emergencyContact: '+971-50-555-0192',
    optedIn: true,
  },
  {
    deviceId: 'dev_3c9a',
    seat: '15A',
    name: 'Elena Rostova',
    bloodType: 'O-',
    emergencyContact: '+1-555-0114',
    optedIn: true,
  },
  {
    deviceId: 'dev_6a12',
    seat: '16B',
    name: 'Daniel Brooks',
    bloodType: 'A-',
    emergencyContact: '+1-555-0177',
    optedIn: true,
  },
];

/**
 * Plain-code pre-filter using Remote Config thresholds.
 * Normal cruise sensor summaries never invoke the AI model.
 */
export function passesPreFilter(
  features: SensorFeatures,
  config: Pick<RemoteConfigValues, 'impact_peak_g' | 'freefall_ms'>
): boolean {
  if (features.peakG >= config.impact_peak_g) {
    return true;
  }
  if (features.freefallMs >= config.freefall_ms) {
    return true;
  }
  if (Math.abs(features.pressureDeltaHpa) >= 5.0) {
    return true;
  }
  return false;
}

export function generateTelemetryFrame(
  scenario: TelemetryScenarioKind,
  windowMs: number = 1000,
  seatJitter: number = 0
): SimulatedTelemetryFrame {
  const jitter = Number((seatJitter * 0.08).toFixed(2));

  switch (scenario) {
    case 'cruise': {
      const peakG = Number((1.08 + Math.abs(jitter)).toFixed(2));
      return {
        scenario,
        summary: {
          windowMs,
          peakG,
          meanG: 1.0,
          gyroPeakDps: 9 + Math.round(seatJitter * 2),
          pressureDeltaHpa: 0.0,
          freefallMs: 0,
        },
        features: {
          peakG,
          meanG: 1.0,
          freefallMs: 0,
          gyroPeakDps: 9 + Math.round(seatJitter * 2),
          pressureDeltaHpa: 0.0,
          stillnessAfterMs: 0,
          phoneHeldInHand: false,
        },
      };
    }

    case 'turbulence': {
      const peakG = Number((2.45 + jitter).toFixed(2));
      return {
        scenario,
        summary: {
          windowMs,
          peakG,
          meanG: 1.18,
          gyroPeakDps: 54 + Math.round(seatJitter * 6),
          pressureDeltaHpa: -0.2,
          freefallMs: 0,
        },
        features: {
          peakG,
          meanG: 1.18,
          freefallMs: 0,
          gyroPeakDps: 54 + Math.round(seatJitter * 6),
          pressureDeltaHpa: -0.2,
          stillnessAfterMs: 0,
          phoneHeldInHand: false,
        },
      };
    }

    case 'drop': {
      const peakG = Number((4.35 + jitter * 0.4).toFixed(2));
      return {
        scenario,
        summary: {
          windowMs,
          peakG,
          meanG: 1.03,
          gyroPeakDps: 190,
          pressureDeltaHpa: 0.0,
          freefallMs: 260,
        },
        features: {
          peakG,
          meanG: 1.03,
          freefallMs: 260,
          gyroPeakDps: 190,
          pressureDeltaHpa: 0.0,
          stillnessAfterMs: 400,
          phoneHeldInHand: true,
        },
      };
    }

    case 'decompression': {
      return {
        scenario,
        summary: {
          windowMs,
          peakG: 1.45,
          meanG: 1.05,
          gyroPeakDps: 38,
          pressureDeltaHpa: -14.8,
          freefallMs: 0,
        },
        features: {
          peakG: 1.45,
          meanG: 1.05,
          freefallMs: 0,
          gyroPeakDps: 38,
          pressureDeltaHpa: -14.8,
          stillnessAfterMs: 1200,
          phoneHeldInHand: false,
        },
      };
    }

    case 'impact': {
      const peakG = Number((6.2 + jitter).toFixed(2));
      return {
        scenario,
        summary: {
          windowMs,
          peakG,
          meanG: 1.4,
          gyroPeakDps: 310 + Math.round(seatJitter * 15),
          pressureDeltaHpa: 0.2,
          freefallMs: 420,
        },
        features: {
          peakG,
          meanG: 1.4,
          freefallMs: 420,
          gyroPeakDps: 310 + Math.round(seatJitter * 15),
          pressureDeltaHpa: 0.2,
          stillnessAfterMs: 3500,
          phoneHeldInHand: false,
        },
      };
    }
  }
}
