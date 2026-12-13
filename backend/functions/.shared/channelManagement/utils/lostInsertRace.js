// On Aurora DSQL the loser of two simultaneous inserts fails on the unique key (23505) or, because DSQL
// checks conflicts only at commit, with a commit conflict (40001). Both mean another request wrote the row.
const LOST_INSERT_RACE_CODES = new Set(["23505", "40001"]);

export const isLostInsertRace = (error) => LOST_INSERT_RACE_CODES.has(error?.code ?? error?.driverError?.code);
