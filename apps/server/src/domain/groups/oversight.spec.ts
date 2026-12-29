import { overseesGroup } from './oversight.js';

describe('overseesGroup (slices 56c, 56d)', () => {
  it('is for group roles, the Strategy Office and the MD/CEO', () => {
    expect(overseesGroup({ roles: ['STRATEGY_OFFICE'], groupRole: null })).toBe(
      true,
    );
    expect(overseesGroup({ roles: ['CEO'], groupRole: null })).toBe(true);
    expect(overseesGroup({ roles: ['BOARD'], groupRole: 'GROUP_BOARD' })).toBe(
      true,
    );
    expect(overseesGroup({ roles: ['BOARD'], groupRole: null })).toBe(false);
    expect(
      overseesGroup({ roles: ['EXECUTIVE_SPONSOR'], groupRole: null }),
    ).toBe(false);
  });

  it('is never from a group view', () => {
    expect(
      overseesGroup({ roles: ['CEO'], groupRole: null, groupView: true }),
    ).toBe(false);
  });
});
