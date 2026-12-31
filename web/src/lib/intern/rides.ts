// Rides to away games: offers with place, time and free seats. Everyone signed in sees them.
import { q, tx } from '../db';

export interface Ride {
  id: number;
  driver_id: number;
  driver: { first_name: string; last_name: string; jersey_number: number | null };
  origin: string;
  depart_time: string; // "HH:MM"
  seats: number;
  free: number;
  passengers: { id: number; first_name: string; last_name: string; jersey_number: number | null }[];
}

export async function ridesFor(matchId: number): Promise<Ride[]> {
  const rides = await q(
    `select r.id, r.driver_id, r.origin, to_char(r.depart_time, 'HH24:MI') as depart_time, r.seats,
            m.first_name, m.last_name, m.jersey_number
     from intern_rides r join intern_members m on m.id = r.driver_id and m.removed_at is null
     where r.match_id = $1 order by r.depart_time, r.id`,
    [matchId],
  );
  const pax = await q(
    `select p.ride_id, m.id, m.first_name, m.last_name, m.jersey_number
     from intern_ride_passengers p join intern_members m on m.id = p.member_id and m.removed_at is null
     where p.match_id = $1 order by m.jersey_number nulls last, m.first_name`,
    [matchId],
  );
  return rides.map((r) => {
    const passengers = pax.filter((p) => p.ride_id === r.id).map(({ ride_id: _, ...p }) => p);
    const { first_name, last_name, jersey_number, ...ride } = r;
    return { ...ride, driver: { first_name, last_name, jersey_number }, passengers, free: Math.max(0, r.seats - passengers.length) };
  });
}

// Offer a ride (or change the own offer). Only for members who said yes to the game; the caller checks that.
export async function offerRide(matchId: number, driverId: number, origin: string, departTime: string, seats: number) {
  const place = origin.trim().slice(0, 80);
  if (!place) return 'Gib den Abfahrtsort an.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(departTime)) return 'Gib die Uhrzeit an.';
  if (!Number.isInteger(seats) || seats < 1 || seats > 8) return 'Zwischen 1 und 8 Plätze.';
  await q(
    `insert into intern_rides (match_id, driver_id, origin, depart_time, seats) values ($1, $2, $3, $4, $5)
     on conflict (match_id, driver_id) do update set origin = excluded.origin, depart_time = excluded.depart_time, seats = excluded.seats`,
    [matchId, driverId, place, departTime, seats],
  );
  // a driver does not ride along elsewhere
  await q(`delete from intern_ride_passengers where match_id = $1 and member_id = $2`, [matchId, driverId]);
  return undefined;
}

export async function withdrawRide(matchId: number, driverId: number) {
  await q(`delete from intern_rides where match_id = $1 and driver_id = $2`, [matchId, driverId]);
}

// Join a ride; joining another one moves the seat ("Stattdessen hier mitfahren"). False when the car is full.
export async function joinRide(matchId: number, rideId: number, memberId: number) {
  // The ride row is locked first and the seats are counted after that, so two people cannot take the last seat
  // at the same moment.
  return tx(async (q) => {
    const [ride] = await q(`select seats from intern_rides where id = $2 and match_id = $1 and driver_id <> $3 for update`, [matchId, rideId, memberId]);
    if (!ride) return false;
    const [{ n }] = await q(`select count(*)::int as n from intern_ride_passengers where ride_id = $1 and member_id <> $2`, [rideId, memberId]);
    if (n >= ride.seats) return false;
    await q(
      `insert into intern_ride_passengers (match_id, member_id, ride_id) values ($1, $3, $2)
       on conflict (match_id, member_id) do update set ride_id = excluded.ride_id`,
      [matchId, rideId, memberId],
    );
    return true;
  });
}

export async function leaveRide(matchId: number, memberId: number) {
  await q(`delete from intern_ride_passengers where match_id = $1 and member_id = $2`, [matchId, memberId]);
}
