// matte: edge-accurate cut-out from photo + rough mask. raw in: src.rgb (W*H*3), mask.gray (W*H), solid.gray (force inside), net.gray (cloth where sky shows through)
#include <cstdio>
#include <cmath>
#include <vector>
#include <algorithm>
#include <thread>
using namespace std; typedef vector<float> V;
int W,H;
template<class F> void rows(F f){vector<thread> t;int n=8;for(int k=0;k<n;k++)t.emplace_back([&,k]{for(int y=H*k/n;y<H*(k+1)/n;y++)f(y);});for(auto&x:t)x.join();}
void gauss(V&a,float s){int r=ceil(s*3);V k(2*r+1);float S=0;for(int i=-r;i<=r;i++)S+=k[i+r]=exp(-i*i/(2*s*s));for(auto&x:k)x/=S;V b(a.size());
 rows([&](int y){for(int x=0;x<W;x++){float v=0;for(int i=-r;i<=r;i++)v+=k[i+r]*a[y*W+min(W-1,max(0,x+i))];b[y*W+x]=v;}});
 rows([&](int y){for(int x=0;x<W;x++){float v=0;for(int i=-r;i<=r;i++)v+=k[i+r]*b[min(H-1,max(0,y+i))*W+x];a[y*W+x]=v;}});}
void box(V&a,int r){V b(a.size());rows([&](int y){double s=0;for(int i=-r;i<=r;i++)s+=a[y*W+min(W-1,max(0,i))];for(int x=0;x<W;x++){b[y*W+x]=s/(2*r+1);s+=a[y*W+min(W-1,x+r+1)]-a[y*W+max(0,x-r)];}});
 vector<thread> t;for(int k=0;k<8;k++)t.emplace_back([&,k]{for(int x=W*k/8;x<W*(k+1)/8;x++){double s=0;for(int i=-r;i<=r;i++)s+=b[min(H-1,max(0,i))*W+x];for(int y=0;y<H;y++){a[y*W+x]=s/(2*r+1);s+=b[min(H-1,y+r+1)*W+x]-b[max(0,y-r)*W+x];}}});for(auto&x:t)x.join();}
void smooth(V&a,float s){if(s<6)gauss(a,s);else{int r=max(1,(int)round(s));for(int i=0;i<3;i++)box(a,r);}}
// colour field from weighted samples, finest scale that has support wins
void field(const V*I,const V&w,vector<float> sc,V*out){V done(W*H,0);for(int c=0;c<3;c++)out[c].assign(W*H,0);
 for(float s:sc){V ww=w;smooth(ww,s);V p[3];for(int c=0;c<3;c++){p[c]=I[c];for(int i=0;i<W*H;i++)p[c][i]*=w[i];smooth(p[c],s);}
  for(int i=0;i<W*H;i++){float a=min(1.f,ww[i]/.12f)*(1-done[i]);if(ww[i]<1e-5)a=0;if(a>0){for(int c=0;c<3;c++)out[c][i]+=a*p[c][i]/ww[i];done[i]+=a;}}}
 for(int i=0;i<W*H;i++)if(done[i]>0)for(int c=0;c<3;c++)out[c][i]/=done[i];}
void dist(const V&in,V&d){ // chamfer distance to in>0
 d.resize(W*H);for(int i=0;i<W*H;i++)d[i]=in[i]>0?0:1e6;
 auto R=[&](int i,int x,int y,int dx,int dy,float c){x+=dx;y+=dy;if(x>=0&&y>=0&&x<W&&y<H)d[i]=min(d[i],d[y*W+x]+c);};
 for(int y=0;y<H;y++)for(int x=0;x<W;x++){int i=y*W+x;R(i,x,y,-1,0,1);R(i,x,y,0,-1,1);R(i,x,y,-1,-1,1.414);R(i,x,y,1,-1,1.414);}
 for(int y=H-1;y>=0;y--)for(int x=W-1;x>=0;x--){int i=y*W+x;R(i,x,y,1,0,1);R(i,x,y,0,1,1);R(i,x,y,1,1,1.414);R(i,x,y,-1,1,1.414);}}
float ss(float a,float b,float x){x=min(1.f,max(0.f,(x-a)/(b-a)));return x*x*(3-2*x);}
vector<unsigned char> rd(const char*f,size_t n){vector<unsigned char> b(n);FILE*p=fopen(f,"rb");if(!p||fread(b.data(),1,n,p)!=n){printf("read %s\n",f);exit(1);}fclose(p);return b;}
int main(int c_,char**v){W=atoi(v[1]);H=atoi(v[2]);int N=W*H;auto s=rd("src.rgb",N*3),m=rd("mask.gray",N),so=rd("solid.gray",N),ne=rd("net.gray",N),cu=rd("cut.gray",N);
 V I[3],D[3],M(N);for(int c=0;c<3;c++){I[c].resize(N);for(int i=0;i<N;i++)I[c][i]=s[i*3+c]/255.f;D[c]=I[c];gauss(D[c],1.1);}
 for(int i=0;i<N;i++)M[i]=max(m[i]/255.f*(1-cu[i]/255.f),so[i]/255.f);
 V in(N),outd,ind;for(int i=0;i<N;i++)in[i]=M[i]>.5;dist(in,outd);for(int i=0;i<N;i++)in[i]=M[i]<=.5;dist(in,ind);
 // background field: photo pixels safely outside the figure. The fine scale matters by the rocks, the coarse one spans the figure
 V wb(N);for(int i=0;i<N;i++)wb[i]=outd[i]>16&&M[i]<.02;V B[3];field(D,wb,{10,24,60,160,420},B);
 V sky(N);rows([&](int y){for(int x=0;x<W;x++)sky[y*W+x]=1-ss(1880,1930,y);});
 // the sky band just above the horizon differs from the rock below: use only sky samples for the sky zone
 V ws=wb;for(int i=0;i<N;i++){float Y=(D[0][i]+D[1][i]+D[2][i])/3;if(i/W>1935||Y<.45)ws[i]=0;}V S[3];field(D,ws,{24,60,160,420},S);
 for(int c=0;c<3;c++)for(int i=0;i<N;i++)B[c][i]=B[c][i]*(1-sky[i])+S[c][i]*sky[i];
 // foreground field: clearly-figure pixels
 V wf(N);for(int i=0;i<N;i++){float yb=B[0][i]+B[1][i]+B[2][i],y=D[0][i]+D[1][i]+D[2][i];float dl=1-y/max(yb,.05f);wf[i]=sky[i]>.5?(dl>.36&&outd[i]<90):(ind[i]>5);}
 V F[3];field(D,wf,{3,7,16,40},F);
 V A(N);
 for(int i=0;i<N;i++){float d2=0,p=0;for(int c=0;c<3;c++){float fb=F[c][i]-B[c][i];d2+=fb*fb;p+=(D[c][i]-B[c][i])*fb;}
  float key=min(1.f,max(0.f,p/max(d2,1e-4f)));
  float k=ss(.07,.78,key);
  // sky zone: trust the colour; deep inside the figure it is only allowed to open where the cloth is netted
  float open=max(ne[i]/255.f,1-ss(5,11,ind[i]));float as=max(k,1-open);if(ne[i]>128&&ind[i]>6)as=ss(.30,.62,key);
  if(outd[i]>75)as=0;
  // rock zone: the mask leads; colour refines it where the two sides differ enough to tell apart
  float mm=ss(.36,.90,M[i]);int X0=i%W,Y0=i/W;float conf=ss(.0025,.02,d2)*.55*(1-ss(4,9,max(outd[i],ind[i])));conf*=ss(1150,1180,X0)*(1-ss(2380,2480,Y0));float al=mm*(1-conf)+ss(.2,.8,key)*conf;
  A[i]=as*sky[i]+al*(1-sky[i]);if(X0>1190&&Y0>1870&&Y0<1960)A[i]=max(A[i],max(as*(1-ss(1925,1945,Y0)),mm*ss(1885,1915,Y0)));if(so[i]>128&&ind[i]>8)A[i]=1;}
 // drop specks that are not attached to the figure: keep blobs reachable from the solid body
 {vector<char> on(N,0);vector<int> q;for(int i=0;i<N;i++)if(ind[i]>12){on[i]=1;q.push_back(i);}for(size_t h=0;h<q.size();h++){int i=q[h],x=i%W,y=i/W;for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H)continue;int j=Y*W+X;if(!on[j]&&A[j]>.10){on[j]=1;q.push_back(j);}}}
  for(int i=0;i<N;i++)if(!on[i])A[i]=0;}
 // grain: non-local means (averages only look-alike patches, so weave, lashes and jewellery stay sharp)
 V L(N),Cb(N),Cr(N);for(int i=0;i<N;i++){L[i]=.299*I[0][i]+.587*I[1][i]+.114*I[2][i];Cb[i]=I[2][i]-L[i];Cr[i]=I[0][i]-L[i];}
 // noise level by brightness, from the finest detail band
 vector<vector<float>> hb(16);for(int y=2;y<H-2;y+=3)for(int x=2;x<W-2;x+=3){int i=y*W+x;if(A[i]<.99)continue;float h=L[i]-.25f*(L[i-1]+L[i+1]+L[i-W]+L[i+W]);hb[min(15,int(D[1][i]*24))].push_back(fabs(h));}
 float sg[16];float lastS=.02;for(int b=0;b<16;b++){if(hb[b].size()>500){nth_element(hb[b].begin(),hb[b].begin()+hb[b].size()/2,hb[b].end());lastS=hb[b][hb[b].size()/2]/.6745f/1.118f;}sg[b]=lastS;printf("%.3f ",sg[b]);}puts("noise");
 V vr(N);for(int i=0;i<N;i++){float q=sg[min(15,int(D[1][i]*24))];vr[i]=max(q*q,1e-5f);}gauss(vr,3);
 const int R=9,T=6;vector<V> ac(T,V(N*4,0.f));vector<pair<int,int>> of;for(int dy=-R;dy<=R;dy++)for(int dx=-R;dx<=R;dx++)if(dx*dx+dy*dy<=R*R)of.push_back({dx,dy});
 {vector<thread> t;for(int k=0;k<T;k++)t.emplace_back([&,k]{V d(N),e(N);for(size_t q=k;q<of.size();q+=T){int dx=of[q].first,dy=of[q].second;
   for(int y=0;y<H;y++)for(int x=0;x<W;x++){int X=min(W-1,max(0,x+dx)),Y=min(H-1,max(0,y+dy));int i=y*W+x,j=Y*W+X;float a=L[i]-L[j],b=Cb[i]-Cb[j],c=Cr[i]-Cr[j];d[i]=a*a+.10f*(b*b+c*c);}
   const int P=3;for(int y=0;y<H;y++){float z=0;for(int x=-P;x<W;x++){if(x+P<W)z+=d[y*W+x+P];if(x-P-1>=0)z-=d[y*W+x-P-1];if(x>=0)e[y*W+x]=z;}}
   vector<float> col(W,0.f);for(int y=-P;y<H;y++){if(y+P<H)for(int x=0;x<W;x++)col[x]+=e[(y+P)*W+x];if(y-P-1>=0)for(int x=0;x<W;x++)col[x]-=e[(y-P-1)*W+x];if(y<0)continue;
    for(int x=0;x<W;x++){int X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H)continue;int i=y*W+x,j=Y*W+X;if(A[i]<=0||A[j]<.5)continue;float m=col[x]/49;float u=max(0.f,m-2.4f*vr[i])/(.75f*vr[i]);if(u>8)continue;float w=exp(-u);float*g=&ac[k][i*4];g[0]+=w*L[j];g[1]+=w*Cb[j];g[2]+=w*Cr[j];g[3]+=w;}}}});for(auto&x:t)x.join();}
 V cb(N),cr(N);for(int i=0;i<N;i++){if(A[i]<=0)continue;float g[4]={0,0,0,0};for(auto&a:ac)for(int c=0;c<4;c++)g[c]+=a[i*4+c];if(g[3]<=0){cb[i]=Cb[i];cr[i]=Cr[i];continue;}
  L[i]=L[i]*.45f+.55f*g[0]/g[3];cb[i]=g[1]/g[3];cr[i]=g[2]/g[3];}
 vector<unsigned char> o(N*4);for(int i=0;i<N;i++){float r=L[i]+cr[i],b=L[i]+cb[i],g=(L[i]-.299f*r-.114f*b)/.587f;float px[3]={r,g,b},a=A[i];
  // take the sky/rock back out of the half-covered pixels
  if(a<.995&&a>0){float t=ss(.35,.95,a);for(int c=0;c<3;c++){float u=(px[c]-(1-a)*B[c][i])/max(a,.05f);u=min(max(u,F[c][i]-.10f),F[c][i]+.10f);px[c]=F[c][i]*(1-t)+u*t;}}
  for(int c=0;c<3;c++)o[i*4+c]=min(255.f,max(0.f,px[c]*255+.5f));o[i*4+3]=a*255+.5f;}
 FILE*p=fopen("out.rgba","wb");fwrite(o.data(),1,o.size(),p);fclose(p);}
