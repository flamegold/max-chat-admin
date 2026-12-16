import { WebGLRenderer, Scene, OrthographicCamera, BoxGeometry, Mesh, MeshBasicMaterial, Color } from "three";
export function mountChart(element, values, max) {
    let renderer;
    try { renderer = new WebGLRenderer({alpha:true,antialias:true}); } catch { return null; }
    const scene=new Scene(), len=values.length;
    const cam=new OrthographicCamera(0,len,1.02,0,0.1,50);
    cam.position.set(0,0,5);
    const accent=new Color(getComputedStyle(element).getPropertyValue("--accent").trim()||"#0b6bff");
    const material=new MeshBasicMaterial({color:accent});
    const edge=new MeshBasicMaterial({color:accent.clone().multiplyScalar(.73)});
    const geometry=new BoxGeometry(1,1,1);
    values.forEach((v,i)=>{
        if(!(v>0))return;
        const h=v/max;
        const bar=new Mesh(geometry,material);
        bar.scale.set(.55,h,.1);bar.position.set(i+.485,h/2,.12);scene.add(bar);
        const side=new Mesh(geometry,edge);
        side.scale.set(.14,h,.08);side.position.set(i+.83,h/2,.1);scene.add(side);
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    element.appendChild(renderer.domElement);
    const draw=()=>{ const {width,height}=element.getBoundingClientRect(); if(width&&height){renderer.setSize(width,height);renderer.render(scene,cam);} };
    const observer=new ResizeObserver(draw);observer.observe(element);draw();
    return ()=>{observer.disconnect();renderer.domElement.remove();geometry.dispose();material.dispose();edge.dispose();renderer.dispose();};
}
