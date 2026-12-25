// Redis time keeps the sliding window independent of node clock skew.
// The unique member prevents simultaneous attempts sharing a timestamp from collapsing.
export const chatWindow = `
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
local key=KEYS[1]
redis.call('ZREMRANGEBYSCORE',key,'-inf',now-10000)
if redis.call('ZCARD',key)>=5 then
 local first=redis.call('ZRANGE',key,0,0,'WITHSCORES')
 return math.max(1,tonumber(first[2])+10000-now)
end
redis.call('ZADD',key,now,ARGV[1])
redis.call('PEXPIRE',key,10000)
return 0
`;
