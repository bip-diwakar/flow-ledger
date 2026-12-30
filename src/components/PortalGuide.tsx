"use client";
import { useState } from "react";
import { VoiceLanguage } from "./VoiceLanguage";
import { useVoiceInput,useVoicePlayback } from "@/lib/voice";
import { processStory } from "@/lib/processStory";
import { readChat } from "@/lib/readChat";
import type { EnrichedDiagnosis } from "@/lib/schema";

export function PortalGuide({diagnosis:d,token,spotlight,language,setLanguage}:{language:string;setLanguage:(language:string)=>void;diagnosis:EnrichedDiagnosis;token:string;spotlight:(id:string)=>void}) {
  const [index,setIndex]=useState(-1);
  const [question,setQuestion]=useState("");
  const [answer,setAnswer]=useState("");
  const [busy,setBusy]=useState(false);
  const [guided,setGuided]=useState(false);
  const voice=useVoicePlayback(language);
  const mic=useVoiceInput((s,final)=>{if(final)setQuestion(v=>[v,s].filter(Boolean).join(" "));},language);
  const {routeSteps,alternate}=processStory(d.process);
  const pt=language==="pt-PT";
  const parts=routeSteps.map(s=>{
    const actor=d.actors.find(a=>a.id===s.actorId)?.role ?? "Team";
    return {id:s.id,text:`${actor}: ${s.label}. ${s.tool==="none"?"":(pt?"Ferramenta: ":"Tool: ")+s.tool+"."} ${s.waitTime?(pt?"Espera: ":"Wait: ")+s.waitTime+".":""} ${s.description === s.label ? "" : s.description}`};
  });
  if(alternate)parts.push({id:alternate.to.id,text:`${pt?"Exceção":"Exception"}: ${alternate.from.label} → ${alternate.to.label}. ${alternate.label ?? ""}`});
  function walk(n:number){setIndex(n);spotlight(parts[n]?.id ?? "");if(parts[n])voice.speak(parts[n].text);else voice.stop();}
  return <section className="my-4 space-y-3 rounded-xl bg-white p-4">
    <div className="flex flex-wrap items-center gap-3">
      {parts.length>0 && <button className="font-semibold text-action" onClick={()=>walk(index<0?0:(index+1<parts.length?index+1:-1))}>{index<0?"▶ Walk me through this":index===parts.length-1?"Finish walkthrough":"Next step →"}</button>}
      {index>=0 && <button onClick={()=>walk(index-1)}>Back</button>}
      <VoiceLanguage value={language} onChange={v=>{mic.stop();voice.stop();setLanguage(v);}}/>
    </div>
    {parts[index] && <p aria-live="polite">{index+1}/{parts.length} · {parts[index].text}</p>}
    <details><summary>Ask about this report</summary><form className="mt-2 flex gap-2" onSubmit={async e=>{
      e.preventDefault();if(!question.trim()||busy)return;mic.stop();voice.stop();setBusy(true);setAnswer("");setGuided(false);
      try {const response=await fetch(`/api/share/${encodeURIComponent(token)}/ask`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question,language,focus:parts[index]?.id ?? ""})});
        const text=await readChat(response,(s,g)=>{setAnswer(s);setGuided(g);});voice.speak(text);
      } catch {setAnswer("Could not reach the report. Try again.");} finally {setBusy(false);}
    }}><input aria-label="Report question" maxLength={2000} className="min-w-0 flex-1 border-b" value={question} onChange={e=>setQuestion(e.target.value)}/>
    {mic.supported && <button type="button" onClick={mic.toggle}>{mic.listening?"Stop":"Speak"}</button>}<button disabled={busy || !question.trim()}>{busy?"Answering…":"Ask"}</button></form>
    <small>{mic.interimTranscript || mic.error}</small><p>{answer}</p>{guided && <small>From the approved report · guided reply</small>}</details>
  </section>;
}
