import { Mission } from '../missions/mission.model';

/**
 * Review RH-029, four eyes — mirror of rh-service `MissionService.assertNotOwnMission`: the
 * billeterie does not price or validate a mission it travels on or planned itself (403 on
 * the server), so those two actions are not offered. Refusing stays available.
 */
export function isOwnMission(mission: Mission, selfId: number | null): boolean {
  return selfId != null && (mission.employeeUserId === selfId || mission.createdBy === selfId);
}
