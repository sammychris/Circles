// For the admin checks in db-tests: people, admins, and calling the admin functions as one of them with the
// second step done. One owner is shared by all of them, as in real life.
let owner = null;
exports.admins = async ({ db }) => {
  const id = async () => {
    const x = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [x]);
    return x;
  };
  const person = async (nickname, born = '1990-01-01') => {
    const x = await id();
    await db.query('insert into public.profiles (id, nickname) values ($1, $2)', [x, nickname]);
    if (born) await db.query('insert into public.birth_dates (id, date_of_birth) values ($1, $2)', [x, born]);
    return x;
  };
  const caller = (user) => async (fn, args = []) => {
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'; set request.jwt.claims = '{"aal":"aal2"}';`);
    try {
      return (await db.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).rows[0].r;
    } finally {
      await db.exec(`reset role; set request.jwt.claim.sub = ''; set request.jwt.claims = '';`);
    }
  };
  if (!owner) {
    const x = await id();
    await db.query("insert into public.admins (user_id, name, role) values ($1, 'Owner', 'owner')", [x]);
    owner = { id: x, call: caller(x) };
  }
  const admin = async (name, can, member = null) => {
    const x = await id();
    await owner.call('admin_team_save', [x, name, `${name.toLowerCase()}@example.com`, can, member, false]);
    return { id: x, call: caller(x) };
  };
  return { owner, admin, person, id };
};
