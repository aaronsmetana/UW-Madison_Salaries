import { describe, it, expect } from 'vitest';
import { computeScreeningResults, type ScreeningSubject, type CohortMember, type PayPoint, type GradeBand } from './screening';

const noReal = (nominal: number) => nominal; // prices flat, for tests that don't exercise erosion

function subject(overrides: Partial<ScreeningSubject> = {}): ScreeningSubject {
  return {
    person_key: 'subj', name: 'Jordan Rivers', title: 'Senior Analyst', job_code: 'J1',
    school: 'College of Letters & Science', department: 'Statistics', pay: 60_000, tenure: 8,
    grade_number: 10, grade_basis: '12mo', band_rate: 60_000, comp_basis: '12 Month', flsa_status: 'Exempt',
    ...overrides,
  };
}

describe('computeScreeningResults', () => {
  it('flags a below-median, compressed subject with a meaningful score', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'p1', job_code: 'J1', comp_basis: '12 Month', pay: 78_000, tenure: 1 }, // distinctly junior, paid more
      { person_key: 'p2', job_code: 'J1', comp_basis: '12 Month', pay: 80_000, tenure: 2 },
      { person_key: 'p3', job_code: 'J1', comp_basis: '12 Month', pay: 90_000, tenure: 12 },
      { person_key: 'p4', job_code: 'J1', comp_basis: '12 Month', pay: 95_000, tenure: 15 },
    ];
    const results = computeScreeningResults({
      subjects: [subject()],
      cohortRows,
      payHistory: [],
      grades: [],
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results).toHaveLength(1);
    const r = results[0];
    expect(r.tooFewPeers).toBe(false);
    expect(r.gapToMed).toBeGreaterThan(0); // below the cohort median
    expect(r.compressionCount).toBeGreaterThan(0); // p1/p2 are distinctly junior and paid more
    expect(r.score).toBeGreaterThan(0);
  });

  it('says how far below the median as a share of it (the tie-break), and the pool of inversions (S1, S3)', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'p1', job_code: 'J1', comp_basis: '12 Month', pay: 78_000, tenure: 1 },
      { person_key: 'p2', job_code: 'J1', comp_basis: '12 Month', pay: 80_000, tenure: 2 },
      { person_key: 'p3', job_code: 'J1', comp_basis: '12 Month', pay: 50_000, tenure: 3 },
      { person_key: 'p4', job_code: 'J1', comp_basis: '12 Month', pay: 90_000, tenure: 12 },
      { person_key: 'p5', job_code: 'J1', comp_basis: '12 Month', pay: 95_000, tenure: 15 },
    ];
    const [r] = computeScreeningResults({ subjects: [subject()], cohortRows, payHistory: [], grades: [], minCohortN: 4, realChange: noReal });
    // The median of the five is 80,000: 60,000 is 25% below it.
    expect(r.belowMedian).toBeCloseTo(0.25, 6);
    // Three peers have less tenure than eight years; two of them are paid more.
    expect(r.lessTenuredN).toBe(3);
    expect(r.tenureInvCount).toBe(2);
    // Above the median, negative.
    const [above] = computeScreeningResults({ subjects: [subject({ pay: 100_000 })], cohortRows, payHistory: [], grades: [], minCohortN: 4, realChange: noReal });
    expect(above.belowMedian).toBeCloseTo(-0.25, 6);
  });

  it('excludes the subject itself and mismatched pay-basis peers from its own cohort', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'subj', job_code: 'J1', comp_basis: '12 Month', pay: 60_000, tenure: 8 }, // self
      { person_key: 'p1', job_code: 'J1', comp_basis: '9 Month', pay: 200_000, tenure: 8 }, // different basis
      { person_key: 'p2', job_code: 'J1', comp_basis: '12 Month', pay: 62_000, tenure: 8 },
    ];
    const results = computeScreeningResults({
      subjects: [subject()],
      cohortRows,
      payHistory: [],
      grades: [],
      minCohortN: 1,
      realChange: noReal,
    });
    expect(results[0].cohortN).toBe(1); // only p2 counts
  });

  it('treats relabeled-equivalent pay bases (Annual ↔ 12 Month) as the same cohort', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'p1', job_code: 'J1', comp_basis: 'Annual', pay: 62_000, tenure: 8 }, // old label
      { person_key: 'p2', job_code: 'J1', comp_basis: '12 Month', pay: 63_000, tenure: 8 }, // new label
      { person_key: 'p3', job_code: 'J1', comp_basis: null, pay: 61_000, tenure: 8 }, // NULL-era, kept
    ];
    const results = computeScreeningResults({
      subjects: [subject({ comp_basis: '12 Month' })],
      cohortRows,
      payHistory: [],
      grades: [],
      minCohortN: 1,
      realChange: noReal,
    });
    expect(results[0].cohortN).toBe(3); // all three count as the same 12-month basis
  });

  // The cohort lookup buckets by (job code, basis) instead of re-filtering per subject, and a subject
  // whose OWN basis is unknown takes a different branch: `sameBasis` treats a blank on either side as
  // "don't exclude", so such a subject must still see the whole job code rather than an empty bucket.
  it('gives a subject with no recorded pay basis the whole job-code cohort', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'p1', job_code: 'J1', comp_basis: '12 Month', pay: 62_000, tenure: 8 },
      { person_key: 'p2', job_code: 'J1', comp_basis: '9 Month', pay: 63_000, tenure: 8 },
      { person_key: 'p3', job_code: 'J1', comp_basis: null, pay: 61_000, tenure: 8 },
      { person_key: 'other', job_code: 'J2', comp_basis: '12 Month', pay: 99_000, tenure: 8 }, // different title
    ];
    for (const unknown of [null, '', '   ']) {
      const results = computeScreeningResults({
        subjects: [subject({ comp_basis: unknown })],
        cohortRows,
        payHistory: [],
        grades: [],
        minCohortN: 1,
        realChange: noReal,
      });
      expect(results[0].cohortN, `basis ${JSON.stringify(unknown)}`).toBe(3); // all of J1, none of J2
    }
  });

  it('marks tooFewPeers below the minimum and skips parity/compression scoring', () => {
    const cohortRows: CohortMember[] = [
      { person_key: 'p1', job_code: 'J1', comp_basis: '12 Month', pay: 90_000, tenure: 1 },
    ];
    const results = computeScreeningResults({
      subjects: [subject()],
      cohortRows,
      payHistory: [],
      grades: [],
      minCohortN: 4,
      realChange: noReal,
    });
    const r = results[0];
    expect(r.tooFewPeers).toBe(true);
    expect(r.percentile).toBeNull();
    expect(r.compressionCount).toBe(0);
  });

  it('flags below-market-floor pay against the grade band', () => {
    const grades: GradeBand[] = [{ grade: 10, basis: '12mo', min: 80_000, max: 120_000 }]; // mid=100k, 85% floor=85k
    const results = computeScreeningResults({
      subjects: [subject({ pay: 70_000, band_rate: 70_000 })], // compa = 0.70, well under 0.85
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results[0].belowMarket).toBe(true);
    expect(results[0].marketCompa).toBeCloseTo(0.7, 2);
  });

  it('does not flag a subject within the market-competitive range', () => {
    const grades: GradeBand[] = [{ grade: 10, basis: '12mo', min: 80_000, max: 120_000 }];
    const results = computeScreeningResults({
      subjects: [subject({ pay: 100_000, band_rate: 100_000 })], // compa = 1.0
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results[0].belowMarket).toBe(false);
  });

  it('reads the band against the full-time rate, not the pay a part-time appointment earns', () => {
    const grades: GradeBand[] = [{ grade: 10, basis: '12mo', min: 80_000, max: 120_000 }];
    const results = computeScreeningResults({
      // Half-time on a $100k rate: earns $50k, which is compa 0.50 against the band — but the rate is mid-range.
      subjects: [subject({ pay: 50_000, band_rate: 100_000 })],
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results[0].belowMarket).toBe(false);
    expect(results[0].marketCompa).toBeCloseTo(1, 6);
    expect(results[0].bandRate).toBe(100_000);
  });

  it('has no band figure without a graded rate', () => {
    const grades: GradeBand[] = [{ grade: 10, basis: '12mo', min: 80_000, max: 120_000 }];
    const results = computeScreeningResults({
      subjects: [subject({ pay: 50_000, band_rate: null })],
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results[0].belowMarket).toBe(false);
    expect(results[0].marketCompa).toBeNull();
    expect(results[0].bandRate).toBeNull();
  });

  it('flags a rate below a minimum-only grade, with no market figure to give', () => {
    const grades: GradeBand[] = [{ grade: 61, basis: '12mo', min: 45_250, max: null }];
    const [below, above] = computeScreeningResults({
      subjects: [
        subject({ person_key: 'a', grade_number: 61, pay: 44_000, band_rate: 44_000 }),
        subject({ person_key: 'b', grade_number: 61, pay: 30_000, band_rate: 60_000 }),
      ],
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(below).toMatchObject({ belowMin: true, belowMarket: false, marketCompa: null, bandRate: 44_000 });
    // Half-time on a rate above the minimum: not below it, though its pay is.
    expect(above).toMatchObject({ belowMin: false, belowMarket: false, marketCompa: null });
  });

  it('flags a rate below a range’s minimum as below the grade minimum and below the market floor', () => {
    const grades: GradeBand[] = [{ grade: 10, basis: '12mo', min: 80_000, max: 120_000 }];
    const [r] = computeScreeningResults({
      subjects: [subject({ pay: 79_000, band_rate: 79_000 })],
      cohortRows: [],
      payHistory: [],
      grades,
      minCohortN: 4,
      realChange: noReal,
    });
    expect(r).toMatchObject({ belowMin: true, belowMarket: true });
  });

  it('flags real-dollar erosion when nominal pay rose but real pay fell', () => {
    const payHistory: PayPoint[] = [
      { person_key: 'subj', month: '2021-11-01', pay: 50_000 },
      { person_key: 'subj', month: '2026-09-01', pay: 54_000 }, // +8% nominal
    ];
    // Prices up 30% over the same months: +8% nominal is a real cut.
    const pricesUp30 = (nominal: number, from: string, to: string) => (from < to ? (1 + nominal) / 1.3 - 1 : nominal);
    const results = computeScreeningResults({
      subjects: [subject()],
      cohortRows: [],
      payHistory,
      grades: [],
      minCohortN: 4,
      realChange: pricesUp30,
    });
    expect(results[0].realErosion).toBe(true);
  });

  it('sets pay against prices over the same months by default, each snapshot its own month (lib/cpi)', () => {
    // Nov 2021 → Sep 2026, prices up 21.2%: +8% is a real cut, +25% is not.
    const run = (to: number) => computeScreeningResults({
      subjects: [subject()], cohortRows: [], grades: [], minCohortN: 4,
      payHistory: [{ person_key: 'subj', month: '2021-11-01', pay: 50_000 }, { person_key: 'subj', month: '2026-09-01', pay: to }],
    })[0].realErosion;
    expect(run(54_000)).toBe(true);
    expect(run(62_500)).toBe(false);
    // Mar → Sep 2026, prices up 2.0%: within one year, a 1.5% raise is still a real cut (annual averages said no).
    const [r] = computeScreeningResults({
      subjects: [subject()], cohortRows: [], grades: [], minCohortN: 4,
      payHistory: [{ person_key: 'subj', month: '2026-03-01', pay: 50_000 }, { person_key: 'subj', month: '2026-09-01', pay: 50_750 }],
    });
    expect(r.realErosion).toBe(true);
  });

  it('does not flag erosion with fewer than two pay-history points', () => {
    const results = computeScreeningResults({
      subjects: [subject()],
      cohortRows: [],
      payHistory: [{ person_key: 'subj', month: '2026-09-01', pay: 60_000 }],
      grades: [],
      minCohortN: 4,
      realChange: noReal,
    });
    expect(results[0].realErosion).toBe(false);
  });
});
