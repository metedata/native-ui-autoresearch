import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { ssim } from "ssim.js";
import { readPng, hashFile } from "./core.mjs";
function opaqueCanvas(width, height) {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data[index] = 255;
    png.data[index + 1] = 255;
    png.data[index + 2] = 255;
    png.data[index + 3] = 255;
  }
  return png;
}

function placeOnCanvas(image, width, height) {
  const canvas = opaqueCanvas(width, height);
  PNG.bitblt(image, canvas, 0, 0, image.width, image.height, 0, 0);
  return canvas;
}

function luminanceAt(image, x, y) {
  const index = (y * image.width + x) * 4;
  return 0.2126 * image.data[index] + 0.7152 * image.data[index + 1] + 0.0722 * image.data[index + 2];
}

function sobelMagnitude(image, x, y) {
  const tl = luminanceAt(image, x - 1, y - 1);
  const tc = luminanceAt(image, x, y - 1);
  const tr = luminanceAt(image, x + 1, y - 1);
  const ml = luminanceAt(image, x - 1, y);
  const mr = luminanceAt(image, x + 1, y);
  const bl = luminanceAt(image, x - 1, y + 1);
  const bc = luminanceAt(image, x, y + 1);
  const br = luminanceAt(image, x + 1, y + 1);
  const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  return Math.hypot(gx, gy);
}

function edgeMetrics(actual, reference) {
  let union = 0;
  let mismatch = 0;
  const threshold = 32;
  for (let y = 1; y < actual.height - 1; y += 1) {
    for (let x = 1; x < actual.width - 1; x += 1) {
      const a = sobelMagnitude(actual, x, y) > threshold;
      const r = sobelMagnitude(reference, x, y) > threshold;
      if (a || r) union += 1;
      if (a !== r) mismatch += 1;
    }
  }
  const mismatchRatio = union ? mismatch / union : 0;
  return { mismatchRatio, score: 1 - mismatchRatio, threshold };
}

function averageCell(image, left, top, right, bottom) {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = (y * image.width + x) * 4;
      red += image.data[index];
      green += image.data[index + 1];
      blue += image.data[index + 2];
      count += 1;
    }
  }
  return count ? [red / count, green / count, blue / count] : [0, 0, 0];
}

function materialMetrics(actual, reference, columns = 10, rows = 8) {
  columns = Math.min(columns, actual.width); rows = Math.min(rows, actual.height);
  const cells = [];
  let totalDelta = 0;
  let totalBrightnessDelta = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = Math.floor(column * actual.width / columns);
      const right = Math.max(left + 1, Math.floor((column + 1) * actual.width / columns));
      const top = Math.floor(row * actual.height / rows);
      const bottom = Math.max(top + 1, Math.floor((row + 1) * actual.height / rows));
      const a = averageCell(actual, left, top, right, bottom);
      const r = averageCell(reference, left, top, right, bottom);
      const delta = Math.hypot(a[0] - r[0], a[1] - r[1], a[2] - r[2]);
      const brightnessDelta = (a[0] + a[1] + a[2] - r[0] - r[1] - r[2]) / 3;
      cells.push({ column, row, delta, brightnessDelta, actualRgb: a, referenceRgb: r });
      totalDelta += delta;
      totalBrightnessDelta += brightnessDelta;
    }
  }
  cells.sort((a, b) => b.delta - a.delta);
  const meanDelta = totalDelta / cells.length;
  const score = Math.max(0, 1 - meanDelta / 441.673);
  return {
    score,
    meanDelta,
    brightnessDelta: totalBrightnessDelta / cells.length,
    worstCells: cells.slice(0, 5)
  };
}

function basicComparison({ nativePath, htmlPath, diffPath, threshold = 0.1 }) {
  const nativeOriginal = readPng(nativePath);
  const htmlOriginal = readPng(htmlPath);
  const width = Math.max(nativeOriginal.width, htmlOriginal.width);
  const height = Math.max(nativeOriginal.height, htmlOriginal.height);
  const native = placeOnCanvas(nativeOriginal, width, height);
  const html = placeOnCanvas(htmlOriginal, width, height);
  const diff = new PNG({ width, height });
  const mismatchPixels = pixelmatch(native.data, html.data, diff.data, width, height, {
    threshold,
    includeAA: false,
    diffMask: true,
    alpha: 0.45,
    diffColor: [255, 67, 67],
    aaColor: [245, 166, 35]
  });
  writeFileSync(diffPath, PNG.sync.write(diff));

  const totalPixels = width * height;
  const pixelScore = 1 - mismatchPixels / totalPixels;
  const structural = width < 3 || height < 3 ? pixelScore : Math.max(0, ssim(native, html, { ssim: "fast", windowSize: Math.min(11, width, height) }).mssim);
  const edge = edgeMetrics(html, native);
  const material = materialMetrics(html, native);
  const widthDelta = Math.abs(nativeOriginal.width - htmlOriginal.width) / Math.max(1, nativeOriginal.width);
  const heightDelta = Math.abs(nativeOriginal.height - htmlOriginal.height) / Math.max(1, nativeOriginal.height);
  const dimensionScore = Math.max(0, 1 - (widthDelta + heightDelta) / 2);
  const contract = {
    valid: nativeOriginal.width === htmlOriginal.width && nativeOriginal.height === htmlOriginal.height,
    native: { width: nativeOriginal.width, height: nativeOriginal.height },
    html: { width: htmlOriginal.width, height: htmlOriginal.height },
    reason: nativeOriginal.width === htmlOriginal.width && nativeOriginal.height === htmlOriginal.height
      ? null
      : "Reference and HTML capture dimensions differ. Fix the crop contract before optimizing pixels."
  };
  const weighted = 0.28 * pixelScore + 0.32 * structural + 0.22 * edge.score + 0.18 * material.score;
  const score = contract.valid ? weighted : 0;
  return {
    score,
    scorePercent: score * 100,
    contract,
    dimensions: { score: dimensionScore, widthDelta, heightDelta },
    pixel: { score: pixelScore, mismatchPixels, mismatchRatio: mismatchPixels / totalPixels, threshold },
    structural: { score: structural, ssim: structural },
    edge,
    material,
    weights: { pixel: 0.28, structural: 0.32, edge: 0.22, material: 0.18 }
  };
}

function alphaMetrics(native, html) {
  const transparentPixels = image => { let count=0; for(let i=3;i<image.data.length;i+=4)if(image.data[i]<255)count++; return count; };
  const nativeTransparentPixels=transparentPixels(native),htmlTransparentPixels=transparentPixels(html),applicable=nativeTransparentPixels>0||htmlTransparentPixels>0;
  const relevance={applicable,nativeTransparentPixels,htmlTransparentPixels,reason:applicable?'Transparency is present in the reference or reconstruction.':'Both images are fully opaque; alpha is diagnostic only.'};
  if(native.width!==html.width||native.height!==html.height)return {...relevance,score:0,mismatchRatio:1};
  let delta=0,mismatched=0;
  for(let i=3;i<native.data.length;i+=4){const d=Math.abs(native.data[i]-html.data[i]);delta+=d;if(d>1)mismatched++;}
  const pixels=native.width*native.height;
  return {...relevance,score:1-delta/(pixels*255),mismatchRatio:mismatched/pixels};
}
function composite(png, background) {
  const output=new PNG({width:png.width,height:png.height});
  for(let i=0;i<png.data.length;i+=4){const a=png.data[i+3]/255;for(let c=0;c<3;c++)output.data[i+c]=Math.round(png.data[i+c]*a+background[c]*(1-a));output.data[i+3]=255;}
  return output;
}
function colorComposites(native,html){
  if(native.width!==html.width||native.height!==html.height)return [];
  return [[255,255,255],[0,0,0],[60,110,220]].map(background=>{const n=composite(native,background),h=composite(html,background);return {background,score:1-pixelmatch(n.data,h.data,null,n.width,n.height,{threshold:0.03,includeAA:true})/(n.width*n.height)};});
}
function geometryMetrics(expected, actual, tolerance=0.5){
  if(!expected||!actual)return {score:null,reason:'No corresponding native layout bounds.'};
  const deltas=Object.fromEntries(['x','y','width','height'].map(k=>[k,Math.abs(expected[k]-actual[k])]));
  const maxDelta=Math.max(...Object.values(deltas));
  return {score:maxDelta<=tolerance?1:Math.max(0,1-maxDelta/Math.max(1,expected.width,expected.height)),passed:maxDelta<=tolerance,maxDelta,deltas,tolerance};
}
function semanticMetrics(reference={},capture={},expected={}){
  const findings=[];
  for(const assertion of capture.semantics?.assertions||[])if(!assertion.passed)findings.push({kind:'assertion',...assertion});
  for(const [id,native] of Object.entries(reference.elements||{})){
    const actual=capture.elements?.[id];
    if(!actual){findings.push({element:id,reason:'Missing semantic element'});continue;}
    if(native.text!==undefined&&native.text!==actual.text)findings.push({element:id,reason:'Text differs',expected:native.text,actual:actual.text});
    if(native.icon&&native.icon!==actual.icon)findings.push({element:id,reason:'Icon identity differs',expected:native.icon,actual:actual.icon});
  }
  for(const [id,value] of Object.entries(expected.elements||{})){
    const actual=capture.elements?.[id];
    if(!actual)findings.push({element:id,reason:'Expected element absent'});
    else for(const field of ['text','icon'])if(value[field]!==undefined&&value[field]!==actual[field])findings.push({element:id,reason:`Expected ${field} differs`});
  }
  const evaluated=Object.keys(reference.elements||{}).length+Object.keys(expected.elements||{}).length+(capture.semantics?.assertions?.length||0);
  return {score:evaluated?findings.length?0:1:null,evaluated,findings};
}
function crop(image,bounds,scale=1){
  const x=Math.round(bounds.x*scale),y=Math.round(bounds.y*scale),width=Math.round(bounds.width*scale),height=Math.round(bounds.height*scale);
  if(x<0||y<0||width<1||height<1||x+width>image.width||y+height>image.height)throw new Error('Region extends beyond comparison image.');
  const out=new PNG({width,height});PNG.bitblt(image,out,x,y,width,height,0,0);return out;
}
export function compareScreenshots(options){
  const {nativePath,htmlPath,diffPath,referenceMetadata,capture,state={},geometryTolerance=0.5}=options;
  mkdirSync(dirname(diffPath),{recursive:true});
  const native=readPng(nativePath),html=readPng(htmlPath);
  const masks=state.masks||[];let maskedPixels=0,comparisonOptions=options;
  if(masks.length){
    const scale=referenceMetadata?.environment.displayScale||1;
    const visited=new Set();
    for(const mask of masks){
      if(!mask.reason?.trim()||!mask.approvedBy?.trim())throw new Error('Comparison masks need an explicit reason and owner.');
      for(const image of [native,html]){
        crop(image,mask.bounds,scale);
        const left=Math.round(mask.bounds.x*scale),top=Math.round(mask.bounds.y*scale),right=left+Math.round(mask.bounds.width*scale),bottom=top+Math.round(mask.bounds.height*scale);
        for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){const i=(y*image.width+x)*4;image.data.set([0,0,0,255],i);if(image===native)visited.add(y*image.width+x);}
      }
    }
    maskedPixels=visited.size;
    const n=join(dirname(diffPath),'masked-native.png'),h=join(dirname(diffPath),'masked-html.png');writeFileSync(n,PNG.sync.write(native));writeFileSync(h,PNG.sync.write(html));comparisonOptions={...options,nativePath:n,htmlPath:h};
  }
  const metrics=basicComparison(comparisonOptions);
  metrics.masks={regions:masks,maskedPixels,excludedRatio:maskedPixels/(native.width*native.height)};
  metrics.alpha=alphaMetrics(native,html);metrics.composites=metrics.alpha.applicable?colorComposites(native,html):[];
  metrics.geometry=geometryMetrics(referenceMetadata?.capture?.logicalBounds,capture?.bounds,geometryTolerance);
  metrics.semantic=semanticMetrics(referenceMetadata?.capture,capture,state.expected);
  metrics.regions=[];
  for(const region of state.regions||[]){
    if(!/^[a-z0-9._-]+$/.test(region.id))throw new Error('Region IDs must be safe identifiers.');
    const scale=referenceMetadata?.environment.displayScale||1;
    const n=crop(native,region.bounds,scale),h=crop(html,region.bounds,scale);
    const nPath=join(dirname(diffPath),`region-${region.id}-native.png`),hPath=join(dirname(diffPath),`region-${region.id}-html.png`);
    writeFileSync(nPath,PNG.sync.write(n));writeFileSync(hPath,PNG.sync.write(h));
    const result=basicComparison({nativePath:nPath,htmlPath:hPath,diffPath:join(dirname(diffPath),`region-${region.id}-diff.png`),threshold:options.threshold});
    metrics.regions.push({id:region.id,kind:region.kind,required:region.required!==false,thresholds:region.thresholds||{},...result,alpha:alphaMetrics(n,h)});
  }
  metrics.weights=metrics.alpha.applicable?{pixel:0.25,structural:0.28,edge:0.18,material:0.14,alpha:0.15}:{pixel:0.28,structural:0.32,edge:0.22,material:0.18};
  metrics.score=metrics.contract.valid?Object.entries(metrics.weights).reduce((sum,[key,w])=>sum+w*metrics[key].score,0):0;
  metrics.scorePercent=metrics.score*100;
  metrics.artifactHashes={native:hashFile(nativePath),html:hashFile(htmlPath),diff:hashFile(diffPath)};
  metrics.version='3.0.0';
  metrics.scoreRole='diagnostic; acceptance also requires the declared geometry, semantics, regions, review and scope gates';
  return metrics;
}
export function compareMotionGeometry(nativeFrames,htmlFrames,{tolerance=0.5}={}){
  const nativeIDs=[...new Set(nativeFrames.flatMap(frame=>Object.keys(frame.elements||{})))];
  if(!nativeIDs.length)return {status:'unverified',score:null,reason:'Native per-frame element bounds are absent; screenshots alone cannot verify trajectories.',elements:[]};
  const trajectories=[],missing=[];let maxDelta=0,maxDisplacementError=0,maxVelocityError=0,maxAccelerationError=0;
  const increasing=nativeFrames.every((frame,index)=>index===0||frame.time>nativeFrames[index-1].time);
  for(const id of nativeIDs){
    const samples=[];
    for(let i=0;i<nativeFrames.length;i++){
      const n=nativeFrames[i].elements?.[id],h=htmlFrames[i].elements?.[id];
      if(!n||!h){missing.push(`${id} at frame ${i}`);continue;}
      const nb=n.bounds||n,hb=h.bounds||h;
      if(['x','y','width','height'].some(key=>!Number.isFinite(nb[key])||!Number.isFinite(hb[key]))){missing.push(`${id} has incomplete bounds at frame ${i}`);continue;}
      const delta=Math.max(...['x','y','width','height'].map(key=>Math.abs(nb[key]-hb[key])));maxDelta=Math.max(maxDelta,delta);
      if(n.visible!==undefined&&h.visible!==n.visible){missing.push(`${id} visibility differs at frame ${i}`);}
      samples.push({time:nativeFrames[i].time,native:nb,html:hb,delta});
    }
    const segments=[];
    for(let i=1;i<samples.length;i++){
      const a=samples[i-1],b=samples[i],dt=b.time-a.time;
      const nd={x:b.native.x-a.native.x,y:b.native.y-a.native.y},hd={x:b.html.x-a.html.x,y:b.html.y-a.html.y};
      const displacementError=Math.hypot(nd.x-hd.x,nd.y-hd.y);maxDisplacementError=Math.max(maxDisplacementError,displacementError);
      const segment={from:a.time,to:b.time,displacementError};
      if(dt>0){segment.nativeVelocity={x:nd.x/dt,y:nd.y/dt};segment.htmlVelocity={x:hd.x/dt,y:hd.y/dt};segment.velocityError=displacementError/dt;maxVelocityError=Math.max(maxVelocityError,segment.velocityError);}
      segments.push(segment);
    }
    for(let i=1;i<segments.length;i++){
      const a=segments[i-1],b=segments[i];if(!a.nativeVelocity||!b.nativeVelocity)continue;
      const dt=(b.to-a.from)/2;
      const error=Math.hypot((b.nativeVelocity.x-a.nativeVelocity.x)-(b.htmlVelocity.x-a.htmlVelocity.x),(b.nativeVelocity.y-a.nativeVelocity.y)-(b.htmlVelocity.y-a.htmlVelocity.y))/dt;
      maxAccelerationError=Math.max(maxAccelerationError,error);b.accelerationError=error;
    }
    trajectories.push({id,samples,segments});
  }
  const status=missing.length?'unverified':maxDelta>tolerance?'rejected':'accepted';
  return {status,score:missing.length?null:maxDelta<=tolerance?1:Math.max(0,1-maxDelta/Math.max(1,tolerance*10)),tolerance,maxDelta,maxDisplacementError,maxVelocityError,maxAccelerationError,missing,elements:trajectories,
    continuity:{status:increasing&&nativeFrames.length>=3&&!missing.length?'measured':'unverified',reason:increasing&&nativeFrames.length>=3?'Continuity is sampled through velocity and acceleration differences; intervals between samples remain unobserved.':'At least three increasing native time samples are required for continuity.'}};
}
export function compareSequence({nativeFrames,htmlFrames,outputDir}){
  if(!nativeFrames?.length||nativeFrames.length!==htmlFrames?.length)return {score:null,valid:false,reason:'Paired native and HTML frame sequences are required.',frames:[]};
  const frames=nativeFrames.map((native,index)=>{
    const html=htmlFrames[index];
    if(!Number.isFinite(native.time)||!Number.isFinite(html.time)||native.time<0||html.time<0||(index>0&&native.time<=nativeFrames[index-1].time)||Math.abs(native.time-html.time)>1e-6)return {time:native.time,score:0,valid:false,reason:'Frame phases differ or are invalid.'};
    const result=compareScreenshots({nativePath:native.image,htmlPath:html.image,diffPath:join(outputDir,`temporal-${index}-diff.png`)});
    return {time:native.time,score:result.score,valid:result.contract.valid,native:{image:relative(outputDir,native.image),sha256:hashFile(native.image)},html:{image:relative(outputDir,html.image),sha256:hashFile(html.image)}};
  });
  return {score:Math.min(...frames.map(f=>f.score)),valid:frames.every(f=>f.valid),frames,motionGeometry:compareMotionGeometry(nativeFrames,htmlFrames)};
}
