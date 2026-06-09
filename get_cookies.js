(function(){
    let c = document.cookie;
    let arr = c.split('; ').map(item=>{
        let [name,value] = item.split('=');
        return {name,value}
    });
    let blob = new Blob([JSON.stringify(arr,null,2)],{type:'application/json'});
    let a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download='cookies.json';
    a.click();
})()