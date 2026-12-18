type Counted = {unread_count?:number|null;unread_missed_call_count?:number|null};
function valid(value:number|null|undefined):number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>0 ? value : 0;
}
export function facilityMessageUnread(thread?:Counted|null) {
  const texts=valid(thread?.unread_count), missed=valid(thread?.unread_missed_call_count);
  return {texts,missed,total:Math.min(Number.MAX_SAFE_INTEGER,texts+missed)};
}
