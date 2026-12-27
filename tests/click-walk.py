# click-walk.py "<css to enter>": prints steps for room-walk.mjs that click 22 random floor spots, then read the page.
# If the last step fails, the page has frozen (that is how room 68's bug shows).
import random,json,sys
random.seed(3);s=[["wait",5000],["click",sys.argv[1]],["wait",6000]]
for i in range(22): s+=[["click","@%d,%d"%(random.randint(300,1600),random.randint(640,980))],["wait",1400]]+([["drag",random.choice([-500,500,-900]),0]] if i%4==3 else [])
print(json.dumps(s+[["key","Escape"],["wait",500],["text"],["shot","after-walk"]]))
