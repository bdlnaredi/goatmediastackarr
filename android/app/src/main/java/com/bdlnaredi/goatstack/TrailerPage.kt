package com.bdlnaredi.goatstack

/**
 * Movie night intro: the page the player shows before a movie. YouTube's own embedded player plays the trailers one
 * after the other; the page tells the app when each one starts (Android.playing) and when all are over or one
 * cannot play (Android.done), so the movie starts.
 */
object TrailerPage {
    fun html(keys: List<String>, origin: String): String {
        val ids = keys.filter { Regex("^[A-Za-z0-9_-]{6,20}$").matches(it) }.joinToString(",") { "\"$it\"" }
        return """<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;inset:0;width:100%;height:100%}</style></head>
<body><div id="p"></div><script>
var ids=[$ids],i=0,p;
function fin(){try{Android.done()}catch(e){}}
function next(){i++;if(i>=ids.length){fin();return}p.loadVideoById(ids[i])}
function onYouTubeIframeAPIReady(){
 if(!ids.length){fin();return}
 p=new YT.Player('p',{width:'100%',height:'100%',videoId:ids[0],host:'https://www.youtube.com',
  playerVars:{autoplay:1,controls:0,playsinline:1,rel:0,modestbranding:1,fs:0,iv_load_policy:3,origin:'$origin'},
  events:{onReady:function(e){e.target.playVideo()},
   onStateChange:function(e){if(e.data===1){try{Android.playing(i)}catch(x){}}if(e.data===0)next()},
   onError:function(){next()}}});
}
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>"""
    }
}
