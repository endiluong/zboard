/** Without the options given as undefined: those mean "the default". */
export const given = <T extends object>(own: T): T => Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)) as T;
