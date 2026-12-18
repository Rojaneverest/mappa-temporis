import { expect, it } from 'vitest';
import { interval } from './interval.ts';

it('measures across BCE and CE without a year zero in the display', () => {
  expect(interval([0,0],[1,1]).years).toBe(1);
  expect(interval([-29,-29],[1969,1969])).toMatchObject({years:1998, overlaps:false});
});
it('finds shared spans regardless of order', () => {
  expect(interval([-201,220],[-26,395])).toEqual({ start:-26, end:220, years:246, overlaps:true });
  expect(interval([5,10],[1,5])).toMatchObject({years:0,overlaps:true});
  expect(interval([7,7],[2,15])).toMatchObject({start:7,end:7,overlaps:true});
});
