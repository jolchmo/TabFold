// Shared vector artwork for the settings header and packaged PNG.
export const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="base" x2=".75" y2="1">
      <stop stop-color="#273562"/><stop offset="1" stop-color="#101431"/>
    </linearGradient>
    <linearGradient id="mint" x2="1" y2=".45">
      <stop stop-color="#3ddacc"/><stop offset="1" stop-color="#9bf8de"/>
    </linearGradient>
    <linearGradient id="blue" x2=".9" y2=".5">
      <stop stop-color="#5670ff"/><stop offset="1" stop-color="#93b7ff"/>
    </linearGradient>
    <linearGradient id="paper" x2=".25" y2="1">
      <stop stop-color="#fff"/><stop offset="1" stop-color="#e4edff"/>
    </linearGradient>
    <linearGradient id="corner" x2=".75" y2="1">
      <stop stop-color="#b8cffc"/><stop offset="1" stop-color="#7396fb"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="252" height="252" rx="60" fill="url(#base)"/>
  <path fill="url(#mint)" d="M44 67Q44 48 63 48H105Q113 48 119 54L134 69Q138 73 146 73H193Q212 73 212 92V156H44Z"/>
  <path fill="url(#blue)" stroke="#1b2348" stroke-width="7" stroke-linejoin="round" d="M40 105Q40 86 59 86H91Q101 86 108 93L122 107Q126 111 134 111H197Q216 111 216 130V155H40Z"/>
  <path fill="url(#paper)" stroke="#161e40" stroke-width="7" stroke-linejoin="round" d="M36 143Q36 124 55 124H78Q88 124 95 131L108 144Q113 149 121 149H220Q220 160 209 171L181 199Q171 209 160 209H57Q36 209 36 188Z"/>
  <path fill="url(#corner)" d="M220 149Q220 160 209 171L181 199Q171 209 160 209Q170 203 170 189V178Q170 159 189 159H200Q214 159 220 149"/>
</svg>`;
