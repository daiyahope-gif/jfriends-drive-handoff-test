// ブラウザーには node:crypto がないので、試作で使う二つだけを同じ結果で用意する。秘密を守る用途には使わない。
const K=[],H0=[];
{const prime=n=>{for(let i=2;i*i<=n;i++)if(n%i===0)return false;return true;},frac=x=>((x-Math.floor(x))*0x100000000)|0;
 for(let n=2;K.length<64;n++)if(prime(n)){if(H0.length<8)H0.push(frac(Math.sqrt(n)));K.push(frac(Math.cbrt(n)));}}
function sha256(text){
 const data=new TextEncoder().encode(text),size=((data.length+72)>>6)<<6,bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
 bytes.set(data);bytes[data.length]=0x80;view.setUint32(size-8,Math.floor(data.length/0x20000000));view.setUint32(size-4,(data.length<<3)>>>0);
 const h=[...H0],w=new Int32Array(64),r=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let at=0;at<size;at+=64){
  for(let i=0;i<64;i++)w[i]=i<16?view.getInt32(at+i*4):(w[i-16]+(r(w[i-15],7)^r(w[i-15],18)^(w[i-15]>>>3))+w[i-7]+(r(w[i-2],17)^r(w[i-2],19)^(w[i-2]>>>10)))|0;
  let [a,b,c,d,e,f,g,z]=h;
  for(let i=0;i<64;i++){const t=(z+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])|0,u=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))|0;z=g;g=f;f=e;e=(d+t)|0;d=c;c=b;b=a;a=(t+u)|0;}
  [a,b,c,d,e,f,g,z].forEach((x,i)=>{h[i]=(h[i]+x)|0;});
 }
 return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
export function createHash(kind){if(kind!=='sha256')throw Error('unsupported-hash');let text='';return {update(x){text+=x;return this;},digest(as){if(as!=='hex')throw Error('unsupported-digest');return sha256(text);}};}
export function randomUUID(){const b=globalThis.crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;const s=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-');}
