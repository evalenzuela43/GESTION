// k6 run -e URL=https://TU.supabase.co -e KEY=anon-key -e TOKEN=jwt-de-un-usuario tests/k6-rendimiento.js
import http from 'k6/http'; import { check, sleep } from 'k6'
export const options = { vus: 20, duration: '30s', thresholds: { http_req_duration: ['p(95)<500'] } } // RNF04
export default function () {
  const r = http.get(`${__ENV.URL}/rest/v1/v_stock?select=*`, { headers: { apikey: __ENV.KEY, Authorization: `Bearer ${__ENV.TOKEN}` } })
  check(r, { 'status 200': x => x.status === 200 }); sleep(1)
}
