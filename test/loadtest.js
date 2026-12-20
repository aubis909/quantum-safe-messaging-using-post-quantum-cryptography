import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 1000,            
  duration: '30s',     
};

export default function () {
  let res = http.get('http://localhost:8000/api/get_kyber_pub/alice');
  check(res, {
    'status was 200': (r) => r.status === 200,
  });
}
