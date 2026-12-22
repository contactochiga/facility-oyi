type AudioSample = {sent:number; received:number; micEnergy:number; remoteEnergy:number};
export function facilityVoiceAudioSample(rows: Iterable<Record<string, unknown>>): AudioSample {
  const out={sent:0,received:0,micEnergy:0,remoteEnergy:0};
  const metric=(value:unknown)=>typeof value==="number" && Number.isFinite(value) && value>=0 ? value : 0;
  for(const row of rows){
    if(row.kind!=="audio" && row.mediaType!=="audio")continue;
    if(row.type==="outbound-rtp")out.sent+=metric(row.packetsSent);
    if(row.type==="inbound-rtp"){out.received+=metric(row.packetsReceived);out.remoteEnergy+=metric(row.totalAudioEnergy);}
    if(row.type==="media-source")out.micEnergy+=metric(row.totalAudioEnergy);
  }
  return out;
}
export function facilityVoiceAudioDelta(first:AudioSample, second:AudioSample) {
  return {sent:second.sent>first.sent,received:second.received>first.received,
    micEnergy:second.micEnergy>first.micEnergy,remoteEnergy:second.remoteEnergy>first.remoteEnergy};
}
