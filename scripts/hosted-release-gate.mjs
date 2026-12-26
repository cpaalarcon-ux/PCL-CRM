// The legacy build label is not unique across staging commits.
export function pageRelease(html){
 const tag=html.match(/<html\b[^>]*>/i)?.[0]||'';
 return {build:tag.match(/\sdata-build="([^"]+)"/)?.[1]||null,commit:tag.match(/\sdata-release-commit="([0-9a-f]{40})"/)?.[1]||null};
}
export function matchesRelease(actual,expected){
 return /^[0-9a-f]{40}$/.test(expected?.commit||'')&&typeof expected?.build==='string'&&actual?.build===expected.build&&actual?.commit===expected.commit;
}
